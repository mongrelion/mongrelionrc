/**
 * CoreX provider — discovers the model catalog from the GoModel gateway and registers
 * it as the `corex` provider.
 *
 * Design rules, learned the hard way:
 * - Gateway metadata (`context_window`, `max_output_tokens`, `capabilities`, `pricing`,
 *   `modes`) is authoritative, with one proven exception: it overstates
 *   `max_output_tokens` (advertises 943718 for GLM-5.3, whose upstream rejects >131072),
 *   so that field is clamped against pi's catalog and the context window. The
 *   hand-written tables below only fill gaps the gateway does not report, and are keyed
 *   by exact model id instead of fuzzy regexes.
 * - Never leave a required pi field undefined. `maxTokens: undefined` crashes
 *   `pi --list-models`; a missing `contextWindow` makes auto-compaction fire every turn.
 * - Discovery must not be able to take pi down: bounded timeout, and a snapshot of the
 *   last successful catalog for offline startup.
 * - The gateway address is read from `GW_BASE_URL` and deliberately has no default:
 *   this repository is public, and the hostname is private infrastructure.
 * - pi resolves `compat` as "auto-detect from URL, then explicit model.compat". Our URL
 *   is unknown to pi, so it falls back to the generic OpenAI profile (wrong in several
 *   ways) and we correct the parts GoModel does not implement.
 * - Model *knowledge* is not ours to invent: pi's own catalog already ships `reasoning`
 *   and `thinkingLevelMap` for the models it knows, keyed by upstream and id. We copy
 *   those, and keep hand-written tables only as a fallback for ids pi does not ship.
 *   `compat` is the opposite — it describes the endpoint pi talks to (GoModel), never
 *   the upstream — so it is never copied from the catalog.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ProviderConfig, ProviderModelConfig } from "@earendil-works/pi-coding-agent";

/** pi's bundled model catalog (the data `pi update --models` refreshes). */
type PiAiCatalog = typeof import("@earendil-works/pi-ai/providers/all");

const PROVIDER = "corex";
const DISCOVERY_TIMEOUT_MS = 15_000;

/**
 * The gateway's OpenAI-compatible base URL, e.g. `https://<host>/v1`. No default on
 * purpose: the address is private, so it must come from the environment.
 */
function resolveBaseUrl(): string {
  const configured = process.env.GW_BASE_URL?.trim();
  if (!configured) {
    throw new Error(
      `${PROVIDER}: GW_BASE_URL is not set. Point it at the gateway's OpenAI-compatible base URL (e.g. https://<host>/v1).`,
    );
  }
  return configured.replace(/\/+$/, "");
}

/** Used only when neither the gateway nor KNOWN_MODELS describes the model. */
const DEFAULT_CONTEXT_WINDOW = 131_072;
const DEFAULT_MAX_TOKENS = 16_384;
/** pi's own convention for System One classifiers (its `jev-latest` entry). */
const CLASSIFIER_CONTEXT_WINDOW = 64_000;
/** Conservative best-effort cache lifetime for models advertising `prompt_caching`. */
const PROMPT_CACHE_SHORT_SECONDS = 300;

type KnownModel = {
  contextWindow?: number;
  maxTokens?: number;
  /** Only for models the gateway describes no capabilities for. */
  reasoning?: boolean;
};

/**
 * What pi 1.3.0's bundled catalog knows but the gateway leaves unset. pi's own catalog is
 * consulted first, so this only covers ids pi does not ship. Consulted only when the
 * gateway reports nothing, so a gateway-side fix always wins.
 */
const KNOWN_MODELS: Record<string, KnownModel> = {
  "opencode-go/kimi-k3": { contextWindow: 1_048_576, maxTokens: 131_072 },
  "opencode-go/mimo-v2.6-flash": { contextWindow: 1_048_576, maxTokens: 131_072 },
  "opencode-go/longcat-2.5-preview-free": { contextWindow: 1_000_000, maxTokens: 131_072 },
  "opencode-go/gemini-4-argon-contributor": { contextWindow: 1_048_576, maxTokens: 65_536 },
  "opencode-go/qwen3.8-max": { contextWindow: 1_000_000, maxTokens: 131_072 },
  "opencode-go/hy3": { maxTokens: 128_000 },
  "opencode-go/grok-4.7": { maxTokens: 500_000 },
  // Qwen-derived entries the gateway lists without any metadata.
  "qwen3.8-flash-next": { reasoning: true },
  // The gateway's bare `deepseek` alias for `opencode-go/deepseek-v4.1-flash` reports
  // `capabilities.vision` but omits `capabilities.reasoning`, which would make pi offer
  // only `off` in /thinking. Verified against the gateway: `thinking: {type: "enabled"}`
  // yields reasoning tokens (and `disabled` yields none).
  "deepseek": { reasoning: true },
};

/** pi's thinking-level vocabulary (`Model.thinkingLevelMap` keys). */
type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
/** Maps a pi level to the provider value; `null` hides that level from `/thinking`. */
type ThinkingLevelMap = Partial<Record<ThinkingLevel, string | null>>;

/**
 * Fallback vocabularies for ids pi's bundled catalog does not ship — pi reads the map from
 * the model-level `thinkingLevelMap` (a `compat.reasoningEffortMap` does not exist and is
 * silently ignored), and levels mapped to null are hidden from `/thinking`.
 *
 * The catalog is consulted first, so these only fire for gateway-only rows such as
 * `zai/glm-5.3-flashx` or the bare `deepseek` alias.
 */
const DEEPSEEK_THINKING_LEVEL_MAP: ThinkingLevelMap = {
  // GoModel's `deepseek` row answers `thinking: {type: "disabled"}` with a clean
  // no-reasoning reply (verified: 13 reasoning tokens -> 0), so `off` is offered. The
  // value itself is unused; pi only checks that it is not null.
  off: "disabled",
  minimal: null,
  low: "low",
  medium: null,
  high: "high",
  xhigh: null,
  max: "max",
};

/** GLM-5.3 family: Z.ai documents only low/high/max, and thinking cannot be disabled. */
const GLM_53_THINKING_LEVEL_MAP: ThinkingLevelMap = {
  off: null,
  minimal: null,
  low: "low",
  medium: null,
  high: "high",
  xhigh: null,
  max: "max",
};

/** GLM-5.2 family: `none` turns thinking off, and the effort ladder is high/max only. */
const GLM_52_THINKING_LEVEL_MAP: ThinkingLevelMap = {
  off: "none",
  minimal: null,
  low: null,
  medium: null,
  high: "high",
  xhigh: null,
  max: "max",
};

/** Models the upstream serves through the OpenAI Responses API only. */
const RESPONSES_ONLY = [/^opencode-go\/gpt-.*luna$/, /^opencode-go\/grok-4\.7$/, /^opencode-go\/muse-spark-/];

/** GoModel serves these through /v1/systemone, which speaks pi's `typesafe-system-one` wire format. */
const CLASSIFIER_API = "typesafe-system-one";
/** `systemone/*` (local llama.cpp) and `typesafe/*` / bare `jev-*` (upstream Jev) all answer on /v1/systemone. */
const CLASSIFIER_PREFIX = /^(?:systemone\/|typesafe\/|jev-)/;

type ClassifierImplementation = NonNullable<ProviderConfig["classifiers"]>[string];
type ClassifyFn = NonNullable<ClassifierImplementation>["classify"];

/**
 * pi keeps classifier implementations on the built-in providers that ship them, and the
 * legacy registration form only routes `classify` for implementations passed to it via
 * `classifiers`. Borrow TypeSafe's System One implementation — GoModel's /v1/systemone
 * speaks that wire format — instead of reimplementing the protocol here.
 */
function resolveSystemOneClassifier(catalog: PiAiCatalog | undefined): ClassifierImplementation {
  try {
    const source = catalog?.builtinProviders().find((provider) => provider.id === "typesafe") as
      | { classify?: ClassifyFn }
      | undefined;
    return source?.classify ? { classify: source.classify } : undefined;
  } catch {
    return undefined;
  }
}

/** Set once at load; classifier models are only advertised when an implementation resolved. */
let classifiersSupported = false;

type GatewayPricing = {
  input_per_mtok?: number;
  output_per_mtok?: number;
  cached_input_per_mtok?: number;
  /** Not emitted by the gateway today; mapped in case it starts to. */
  cached_output_per_mtok?: number;
};

type GatewayModel = {
  id: string;
  owned_by?: string;
  metadata?: {
    display_name?: string;
    modes?: string[];
    categories?: string[];
    context_window?: number;
    max_output_tokens?: number;
    pricing?: GatewayPricing;
    capabilities?: {
      reasoning?: boolean;
      vision?: boolean;
      prompt_caching?: boolean;
    };
  };
};

/** The slice of a pi catalog entry this extension reuses; gateway data still wins. */
type BuiltinCatalogEntry = {
  provider: string;
  reasoning?: boolean;
  contextWindow?: number;
  thinkingLevelMap?: ThinkingLevelMap;
  maxTokens?: number;
};

/** Loaded once per extension load; a failed import only costs the fallback tables. */
async function loadPiAiCatalog(): Promise<PiAiCatalog | undefined> {
  try {
    return await import("@earendil-works/pi-ai/providers/all");
  } catch {
    return undefined;
  }
}

let builtinIndex: Map<string, BuiltinCatalogEntry[]> | undefined;
/** Strictest output ceiling published for an id, across every provider that ships it. */
let builtinMinMaxTokens: Map<string, number> | undefined;

/** Index every chat model pi ships by its own id, so lookups cost nothing per refresh. */
function indexBuiltinCatalog(catalog: PiAiCatalog | undefined): void {
  if (!catalog) return;
  const index = new Map<string, BuiltinCatalogEntry[]>();
  const minMaxTokens = new Map<string, number>();
  for (const provider of catalog.getBuiltinProviders()) {
    for (const model of catalog.getBuiltinModels(provider)) {
      const entries = index.get(model.id) ?? [];
      entries.push({
        provider,
        reasoning: model.reasoning,
        contextWindow: model.contextWindow,
        thinkingLevelMap: model.thinkingLevelMap as ThinkingLevelMap | undefined,
        maxTokens: model.maxTokens,
      });
      index.set(model.id, entries);
      const known = minMaxTokens.get(model.id);
      if (typeof model.maxTokens === "number" && (known === undefined || model.maxTokens < known)) {
        minMaxTokens.set(model.id, model.maxTokens);
      }
    }
  }
  builtinIndex = index;
  builtinMinMaxTokens = minMaxTokens;
}

/**
 * pi's entry for the same model at the same upstream: `zai/glm-5.3` → (`zai`, `glm-5.3`),
 * `openrouter/z-ai/glm-5.3` → (`openrouter`, `z-ai/glm-5.3`), and the bare `glm-5.3` alias →
 * whichever provider the gateway says owns it. Deliberately not fuzzy: an unmatched id
 * falls through to the family tables instead of borrowing another provider's vocabulary.
 */
function builtinEntryFor(model: GatewayModel): BuiltinCatalogEntry | undefined {
  if (!builtinIndex) return undefined;
  const slash = model.id.indexOf("/");
  const lookups: { provider?: string; id: string }[] = [];
  if (slash > 0) lookups.push({ provider: model.id.slice(0, slash), id: model.id.slice(slash + 1) });
  if (model.owned_by) lookups.push({ provider: model.owned_by, id: model.id });
  for (const lookup of lookups) {
    const hit = builtinIndex.get(lookup.id)?.find((entry) => entry.provider === lookup.provider);
    if (hit) return hit;
  }
  return undefined;
}

/** The gateway upstream serving a row: the id prefix, or `owned_by` for bare ids. */
function upstreamOf(model: GatewayModel): string {
  const slash = model.id.indexOf("/");
  return slash > 0 ? model.id.slice(0, slash) : (model.owned_by ?? "");
}

/**
 * The published output ceiling for a row. The gateway overstates it — it claims 943718 for
 * `glm-5.3`, while Z.ai rejects anything above 131072 (`max_tokens parameter is illegal`),
 * and `opencode-go/kimi-k2.6` is given the whole context window as output. pi's catalog
 * carries the real numbers: prefer the entry from the same upstream, and fall back to the
 * strictest ceiling any provider publishes for the same id (a min() can only lower it).
 */
function publishedMaxTokens(model: GatewayModel): number | undefined {
  const own = builtinEntryFor(model)?.maxTokens;
  if (own !== undefined) return own;
  if (!builtinMinMaxTokens) return undefined;
  const slash = model.id.lastIndexOf("/");
  const bare = slash >= 0 ? model.id.slice(slash + 1) : undefined;
  return builtinMinMaxTokens.get(model.id) ?? (bare ? builtinMinMaxTokens.get(bare) : undefined);
}

function familyThinkingLevelMap(id: string): ThinkingLevelMap | undefined {
  const name = id.slice(id.lastIndexOf("/") + 1).toLowerCase();
  if (/^glm-5\.3(-|$)/.test(name)) return GLM_53_THINKING_LEVEL_MAP;
  if (/^glm-5\.2(-|$)/.test(name)) return GLM_52_THINKING_LEVEL_MAP;
  if (isDeepSeek(id)) return DEEPSEEK_THINKING_LEVEL_MAP;
  return undefined;
}

function agentDir(): string {
  return process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
}

const SNAPSHOT_FILE = () => join(agentDir(), "cache", "corex-models.json");

/**
 * Key resolution order: `GW_API_KEY`, then
 * `<agent-dir>/secrets/corex-gomodel.key`. The key does not live in this repo.
 */
function resolveApiKey(): string {
  const fromEnv = process.env.GW_API_KEY;
  if (fromEnv?.trim()) return fromEnv.trim();

  const keyFile = join(agentDir(), "secrets", "corex-gomodel.key");
  if (existsSync(keyFile)) {
    const key = readFileSync(keyFile, "utf8").trim();
    if (key) return key;
  }

  throw new Error(
    `${PROVIDER}: no API key. Set GW_API_KEY, or write the key to ${keyFile} (chmod 600).`,
  );
}

function writeSnapshot(models: GatewayModel[]): void {
  try {
    const file = SNAPSHOT_FILE();
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ fetchedAt: new Date().toISOString(), data: models }));
  } catch {
    // A cache write must never fail discovery.
  }
}

function readSnapshot(): GatewayModel[] | undefined {
  try {
    const parsed = JSON.parse(readFileSync(SNAPSHOT_FILE(), "utf8")) as { data?: GatewayModel[] };
    return Array.isArray(parsed.data) && parsed.data.length > 0 ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function isAbort(error: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError"));
}

/** Raw catalog fetch. Throws on any failure; callers decide how to degrade. */
async function fetchCatalog(signal?: AbortSignal): Promise<GatewayModel[]> {
  const timeout = AbortSignal.timeout(DISCOVERY_TIMEOUT_MS);
  const res = await fetch(`${resolveBaseUrl()}/models`, {
    headers: { Authorization: `Bearer ${resolveApiKey()}` },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) throw new Error(`GET /v1/models returned HTTP ${res.status}`);

  const payload = (await res.json()) as { data?: GatewayModel[] };
  if (!Array.isArray(payload.data) || payload.data.length === 0) {
    throw new Error("GET /v1/models returned no models");
  }

  writeSnapshot(payload.data);
  return payload.data;
}

/** Last successfully built list, so an aborted refresh has something to hand back. */
let lastModels: ProviderModelConfig[] | undefined;
/** Discovery runs on every refresh pass; only complain the first time it fails. */
let warnedAboutDiscovery = false;

function warnOnce(message: string): void {
  if (warnedAboutDiscovery) return;
  warnedAboutDiscovery = true;
  console.error(message);
}

/**
 * Discovery with degradation: an aborted refresh (pi cancels refreshes it no longer
 * needs) returns quietly, a gateway failure falls back to the on-disk snapshot, and
 * only a cold start with no snapshot at all surfaces as an error.
 */
async function discover(signal: AbortSignal | undefined, phase: "startup" | "refresh"): Promise<ProviderModelConfig[]> {
  try {
    lastModels = buildModels(await fetchCatalog(signal));
    return lastModels;
  } catch (error) {
    if (isAbort(error, signal)) {
      const fallback = lastModels ?? buildModels(readSnapshot() ?? []);
      if (fallback.length > 0) return fallback;
      throw new Error(`${PROVIDER}: ${phase} discovery was cancelled and no catalog is available yet.`);
    }

    const message = error instanceof Error ? error.message : String(error);
    const cached = readSnapshot();
    if (cached) {
      warnOnce(`${PROVIDER}: ${phase} discovery failed (${message}); using the cached catalog instead.`);
      lastModels = buildModels(cached);
      return lastModels;
    }

    if (lastModels) {
      warnOnce(`${PROVIDER}: ${phase} discovery failed (${message}); keeping the current catalog.`);
      return lastModels;
    }

    throw new Error(`${PROVIDER}: ${phase} discovery failed (${message}) and no cached catalog exists at ${SNAPSHOT_FILE()}.`);
  }
}

function isClassifierModel(model: GatewayModel): boolean {
  return classifiersSupported && (CLASSIFIER_PREFIX.test(model.id) || model.owned_by === "systemone");
}

/**
 * Entries with no `modes` are kept: several gateway rows (hetzner/*, the unsloth GGUFs)
 * are chat models that simply carry no metadata. Anything that declares modes
 * without `chat`/`responses` — the embedding models — is dropped.
 */
function isChatModel(model: GatewayModel): boolean {
  const modes = model.metadata?.modes;
  if (!modes || modes.length === 0) return true;
  return modes.includes("chat") || modes.includes("responses");
}

function toCost(pricing?: GatewayPricing): ProviderModelConfig["cost"] {
  return {
    input: pricing?.input_per_mtok ?? 0,
    output: pricing?.output_per_mtok ?? 0,
    cacheRead: pricing?.cached_input_per_mtok ?? 0,
    cacheWrite: pricing?.cached_output_per_mtok ?? 0,
  };
}

function isDeepSeek(id: string): boolean {
  return /(^|\/)deepseek/.test(id);
}

/** Upstreams behind the gateway that take the canonical nested `reasoning: {effort}`. */
const NESTED_REASONING_UPSTREAMS = new Set(["zai", "opencode-go", "openrouter"]);

/**
 * Qwen-derived rows. None of them default thinking off, so a request that carries no
 * thinking flag at all still gets a reasoning phase (verified: the Qwen3.8 row returned 26
 * reasoning tokens for "what is 17*23" with no thinking field in the body). pi only
 * sends a *disabling* flag when it knows the format — at thinking=off the auto-detected
 * "openai" format sends nothing unless the model ships `thinkingLevelMap.off`, and the
 * gateway rows below ship no metadata and pi's catalog does not know them.
 */
function isQwenFamily(id: string): boolean {
  return /qwen/i.test(id);
}

/** Rows llama.cpp serves (GGUF quant tag); they read the toggle from the chat template. */
function isLlamaCppRow(id: string): boolean {
  return /(^|\/)unsloth\//.test(id) || /GGUF|:Q\d/i.test(id);
}

function toCompat(model: GatewayModel): Record<string, unknown> {
  // GoModel is not OpenAI: no `store` field, and the `developer` role is not portable
  // across the upstreams behind it, so pi sends `system` (always accepted).
  const compat: Record<string, unknown> = {
    supportsStore: false,
    supportsDeveloperRole: false,
    // GoModel's chat request carries `max_tokens` only and passes unknown fields to the
    // upstream verbatim, so `max_completion_tokens` is ignored end to end (verified: a
    // 16-token `max_completion_tokens` still returned 607 tokens from glm-5.3).
    maxTokensField: "max_tokens",
  };

  if (isQwenFamily(model.id)) {
    // llama.cpp toggles Qwen through chat template kwargs; the vLLM-style endpoints behind
    // the gateway (qwen-derived rows, hetzner/*) take top-level `enable_thinking`. Both verified:
    // the flag takes a trivial prompt from 26 reasoning tokens to 0, its absence leaves
    // thinking on whatever pi's thinking level says.
    compat.thinkingFormat = isLlamaCppRow(model.id) ? "qwen-chat-template" : "qwen";
  }

  if (isDeepSeek(model.id)) {
    compat.thinkingFormat = "deepseek";
    compat.requiresReasoningContentOnAssistantMessages = true;
  } else if (NESTED_REASONING_UPSTREAMS.has(upstreamOf(model))) {
    // pi's `openrouter` thinking format is the nested `reasoning: {effort}` object: the
    // shape GoModel documents as canonical for Z.ai and OpenCode Go (it translates the
    // object and clamps the level to that upstream's vocabulary) and OpenRouter's native
    // parameter. Do not copy `thinkingFormat: "zai"` from pi's catalog here — that
    // describes dialling Z.ai directly, not the gateway (and GLM-5.3 rejects `disabled`).
    compat.thinkingFormat = "openrouter";
  }

  if (model.id.startsWith("opencode-go/")) {
    // GoModel maps pi's session-affinity header onto the upstream session id, which pins
    // the request to a warm prompt cache. pi defaults this to false off OpenRouter.
    compat.sendSessionAffinityHeaders = true;
  }

  return compat;
}

function usesResponsesApi(model: GatewayModel): boolean {
  const modes = model.metadata?.modes ?? [];
  if (modes.includes("responses") && !modes.includes("chat")) return true;
  return RESPONSES_ONLY.some((pattern) => pattern.test(model.id));
}

function toChatModel(model: GatewayModel): ProviderModelConfig {
  const metadata = model.metadata ?? {};
  const capabilities = metadata.capabilities ?? {};
  const known = KNOWN_MODELS[model.id] ?? {};
  const builtin = builtinEntryFor(model);
  // The gateway wins wherever it reports a value; pi's catalog fills the rows it describes
  // with nothing (`opencode-go/beam-free` and the `hetzner/*` passthroughs report no limits
  // at all), and KNOWN_MODELS covers the ids pi does not ship.
  const contextWindow =
    metadata.context_window ?? builtin?.contextWindow ?? known.contextWindow ?? DEFAULT_CONTEXT_WINDOW;
  // `max_tokens` is enforced end to end now (see toCompat), so an overstated ceiling is a
  // 400 from the upstream instead of being ignored.
  const claimedMaxTokens =
    metadata.max_output_tokens ?? builtin?.maxTokens ?? known.maxTokens ?? DEFAULT_MAX_TOKENS;
  const cappedMaxTokens = Math.min(claimedMaxTokens, publishedMaxTokens(model) ?? claimedMaxTokens, contextWindow);
  // A cap equal to the whole window is always rejected (input + output share it), and a
  // cap above it is not a cap: fall back to half the window, which every provider accepts.
  const maxTokens = cappedMaxTokens >= contextWindow ? Math.floor(contextWindow / 2) : cappedMaxTokens;

  // Qwen hybrids think unless a request tells them not to, so pi has to own the toggle even
  // on gateway rows that report no metadata (`hetzner/*`, `corex/unsloth/*`). Registering
  // one as non-reasoning would hide the level entirely and pi would never send the
  // `enable_thinking: false` that switches the reasoning phase off.
  const reasoning =
    capabilities.reasoning ?? builtin?.reasoning ?? known.reasoning ?? (isQwenFamily(model.id) ? true : false);
  // pi's catalog owns the model's effort vocabulary; the family tables cover rows it does
  // not ship (`zai/glm-5.3-flashx`, the bare `deepseek` alias).
  const thinkingLevelMap = builtin?.thinkingLevelMap ?? familyThinkingLevelMap(model.id);

  const config: ProviderModelConfig = {
    id: model.id,
    name: metadata.display_name ?? model.id,
    reasoning,
    contextWindow,
    maxTokens,
    input: capabilities.vision ? ["text", "image"] : ["text"],
    cost: toCost(metadata.pricing),
    compat: toCompat(model),
  };

  if (usesResponsesApi(model)) config.api = "openai-responses";
  if (capabilities.prompt_caching) config.promptCache = { short: PROMPT_CACHE_SHORT_SECONDS };
  if (thinkingLevelMap) config.thinkingLevelMap = { ...thinkingLevelMap };

  return config;
}

function toClassifierModel(model: GatewayModel): ProviderModelConfig {
  return {
    type: "classifier",
    id: model.id,
    name: model.metadata?.display_name ?? model.id,
    api: CLASSIFIER_API,
    input: ["text"],
    cost: toCost(model.metadata?.pricing),
    contextWindow: model.metadata?.context_window ?? CLASSIFIER_CONTEXT_WINDOW,
  };
}

function buildModels(models: GatewayModel[]): ProviderModelConfig[] {
  return models
    .filter((model) => isClassifierModel(model) || isChatModel(model))
    .map((model) => (isClassifierModel(model) ? toClassifierModel(model) : toChatModel(model)));
}

export default async function (pi: ExtensionAPI): Promise<void> {
  if (!process.env.GW_BASE_URL?.trim()) {
    // Not an error: the provider is optional and has no hard-coded endpoint.
    console.error(`${PROVIDER}: GW_BASE_URL is not set; skipping provider registration.`);
    return;
  }

  const catalog = await loadPiAiCatalog();
  indexBuiltinCatalog(catalog);
  const classifier = resolveSystemOneClassifier(catalog);
  classifiersSupported = classifier !== undefined;
  const models = await discover(undefined, "startup");

  pi.registerProvider(PROVIDER, {
    name: "CoreX",
    baseUrl: resolveBaseUrl(),
    apiKey: resolveApiKey(),
    api: "openai-completions",
    models,
    ...(classifier ? { classifiers: { [CLASSIFIER_API]: classifier } } : {}),
    // Re-read the catalog on refresh passes (`/model`, startup refresh) instead of only
    // at extension load. pi waits for this and applies the returned list wholesale.
    refreshModels: async (context) => discover(context.signal, "refresh"),
  });
}
