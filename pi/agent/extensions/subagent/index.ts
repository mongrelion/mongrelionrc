/**
 * Subagent Tool - Delegate tasks to specialized agents
 *
 * Spawns a separate `pi` process for each subagent invocation,
 * giving it an isolated context window.
 *
 * Supports three modes:
 *   - Single: { agent: "name", task: "..." }
 *   - Parallel: { tasks: [{ agent: "name", task: "..." }, ...] }
 *   - Chain: { chain: [{ agent: "name", task: "... {previous} ..." }, ...] }
 *
 * Uses JSON mode to capture structured output from subagents.
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentToolResult, ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Api, Message, Model, Usage } from "@earendil-works/pi-ai";
import { StringEnum } from "@earendil-works/pi-ai";
import {
	CONFIG_DIR_NAME,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	type ExtensionAPI,
	type ExtensionContext,
	formatReadLineRange,
	getAgentDir,
	getMarkdownTheme,
	type JsonAgentSessionEvent,
	truncateHead,
	withFileMutationQueue,
} from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Spacer, Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { type AgentConfig, type AgentScope, discoverAgents } from "./agents.ts";
import { type PickerItem, pickFromList } from "./picker.ts";

const MAX_PARALLEL_TASKS = 8;
const MAX_CONCURRENCY = 4;
const COLLAPSED_ITEM_COUNT = 10;
const PER_TASK_OUTPUT_CAP = 50 * 1024;
const TRUNCATION_NOTICE_RESERVE = 256;

/** Stored value meaning "use whatever the dispatching session uses". */
const INHERIT = "inherit";

const THINKING_LEVELS: ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

type ThinkingChoice = ThinkingLevel | "inherit";

interface AgentChoice {
	/** `provider/id`, or {@link INHERIT}. Absent means nothing has been chosen yet. */
	model?: string;
	/** A level, or {@link INHERIT}. Absent means nothing has been chosen yet. */
	thinking?: ThinkingChoice;
}

let modelStore: Record<string, AgentChoice> | undefined;

function modelStorePath(): string {
	return path.join(getAgentDir(), "subagent-models.json");
}

/**
 * Per-agent model and thinking choices, kept on disk so a choice survives a
 * restart. A missing or corrupt file simply means nothing has been chosen yet.
 * The legacy shape (one model string per agent) is migrated in memory.
 */
function loadModelStore(): Record<string, AgentChoice> {
	if (modelStore) return modelStore;
	modelStore = {};
	try {
		const parsed: unknown = JSON.parse(fs.readFileSync(modelStorePath(), "utf-8"));
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return modelStore;
		for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
			if (typeof value === "string") {
				modelStore[name] = value === INHERIT ? { model: INHERIT } : { model: value };
				continue;
			}
			if (!value || typeof value !== "object") continue;
			const entry = value as Record<string, unknown>;
			const choice: AgentChoice = {};
			if (typeof entry.model === "string") choice.model = entry.model;
			if (typeof entry.thinking === "string") choice.thinking = entry.thinking as ThinkingChoice;
			modelStore[name] = choice;
		}
	} catch {
		/* not configured yet */
	}
	return modelStore;
}

function saveModelStore(): void {
	try {
		fs.mkdirSync(path.dirname(modelStorePath()), { recursive: true });
		fs.writeFileSync(modelStorePath(), `${JSON.stringify(modelStore ?? {}, null, 2)}\n`, {
			encoding: "utf-8",
			mode: 0o600,
		});
	} catch {
		/* best effort: a failed write only costs the remembered default */
	}
}

/** Split `provider/id` on the first slash, since model ids may contain slashes. */
function parseModelRef(ref: string): { provider: string; id: string } | undefined {
	const slash = ref.indexOf("/");
	if (slash <= 0 || slash === ref.length - 1) return undefined;
	return { provider: ref.slice(0, slash), id: ref.slice(slash + 1) };
}

function sessionModelRef(ctx: ExtensionContext): string | undefined {
	return ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined;
}

function isKnownModel(ctx: ExtensionContext, ref: string): boolean {
	return findModel(ctx, ref) !== undefined;
}

function findModel(ctx: ExtensionContext, ref: string): Model<Api> | undefined {
	const parsed = parseModelRef(ref);
	return parsed ? ctx.modelRegistry.find(parsed.provider, parsed.id) : undefined;
}

function isThinkingLevel(value: string): value is ThinkingLevel {
	return (THINKING_LEVELS as string[]).includes(value);
}

/** Levels a model can actually use; a non-reasoning model only accepts `off`. */
function thinkingLevelsFor(model: Model<Api> | undefined): ThinkingLevel[] {
	if (!model) return THINKING_LEVELS;
	const supported = THINKING_LEVELS.filter((level) => model.thinkingLevelMap?.[level] !== null);
	return model.reasoning ? supported : supported.filter((level) => level === "off");
}

/**
 * Every chat model with usable credentials. Models the session scopes with
 * `--models` / `enabledModels` come first and are marked, but nothing is
 * hidden: trying out other models is the point of this picker.
 */
function modelOptions(ctx: ExtensionContext): { ref: string; model: Model<Api>; scoped: boolean }[] {
	const scopedRefs = new Set(ctx.scopedModels.map((scoped) => `${scoped.model.provider}/${scoped.model.id}`));
	const options: { ref: string; model: Model<Api>; scoped: boolean }[] = [];
	const seen = new Set<string>();

	const add = (model: Model<Api>) => {
		const ref = `${model.provider}/${model.id}`;
		if (seen.has(ref)) return;
		seen.add(ref);
		options.push({ ref, model, scoped: scopedRefs.has(ref) });
	};

	for (const scoped of ctx.scopedModels) add(scoped.model);
	for (const model of ctx.modelRegistry.getAvailable()) add(model);
	return options;
}

/** Searchable model picker. Returns a `provider/id` reference, {@link INHERIT}, or `null` on cancel. */
async function pickAgentModel(
	ctx: ExtensionContext,
	agentName: string,
	initial: string | undefined,
): Promise<string | null> {
	const sessionRef = sessionModelRef(ctx);
	const options = modelOptions(ctx);

	const items: PickerItem[] = [
		{
			value: INHERIT,
			label: "inherit session model",
			description: sessionRef ? `follows ${sessionRef}` : "follows the main session",
			searchText: `inherit session model ${sessionRef ?? ""}`,
		},
		...options.map(({ ref, model, scoped }) => ({
			value: ref,
			label: model.name || model.id,
			description: [model.provider, scoped ? "scoped" : undefined, ref === sessionRef ? "session" : undefined]
				.filter(Boolean)
				.join(" \u00b7 "),
			searchText: `${model.id} ${ref} ${model.provider} ${model.name ?? ""}`,
		})),
	];

	return pickFromList(ctx, `Model for the "${agentName}" subagent`, items, {
		footer: `\u2191\u2193 move \u00b7 type to filter \u00b7 enter select \u00b7 esc cancel   (${items.length} choices, all available models)`,
		selectedValue: initial ?? INHERIT,
		maxVisible: 14,
	});
}

/** Thinking-effort picker for one model. Returns a level, {@link INHERIT}, or `null` on cancel. */
async function pickAgentThinking(
	ctx: ExtensionContext,
	agentName: string,
	initial: ThinkingChoice | undefined,
	modelRef: string | undefined,
): Promise<ThinkingChoice | null> {
	const model = modelRef ? findModel(ctx, modelRef) : ctx.model;
	const sessionLevel = ctx.thinkingLevel;

	const items: PickerItem[] = [
		{
			value: INHERIT,
			label: "inherit session thinking",
			description: sessionLevel ? `follows ${sessionLevel}` : "follows the main session",
			searchText: `inherit session thinking ${sessionLevel ?? ""}`,
		},
		...thinkingLevelsFor(model).map((level) => ({
			value: level,
			label: level,
			description:
				level === "off"
					? "no reasoning tokens"
					: level === "xhigh" || level === "max"
						? "most reasoning, slowest and costliest"
						: `${level} reasoning effort`,
			searchText: `${level} thinking reasoning`,
		})),
	];

	const picked = await pickFromList(ctx, `Thinking effort for the "${agentName}" subagent`, items, {
		footer: `\u2191\u2193 move \u00b7 enter select \u00b7 esc keeps "inherit"   (model: ${modelRef ?? "session model"})`,
		selectedValue: initial ?? INHERIT,
		maxVisible: 10,
	});

	if (picked === null) return INHERIT;
	return picked === INHERIT || isThinkingLevel(picked) ? picked : INHERIT;
}

interface ResolvedChoice {
	model?: string;
	thinking?: ThinkingLevel;
}

/**
 * Resolve one agent's model and thinking level, in priority order: the tool
 * call's explicit `model`, the agent's frontmatter pin, the stored choice, then
 * an interactive pick that is remembered. An omitted thinking level means
 * "follow the dispatching session".
 */
async function resolveAgentChoice(
	agent: AgentConfig,
	explicitModel: string | undefined,
	ctx: ExtensionContext,
): Promise<ResolvedChoice> {
	const store = loadModelStore();
	const stored = store[agent.name] ?? {};
	let dirty = false;

	let model = explicitModel ?? agent.model;
	let modelResolved = Boolean(explicitModel || agent.model);

	if (!modelResolved && stored.model !== undefined) {
		if (stored.model === INHERIT) {
			modelResolved = true;
		} else if (isKnownModel(ctx, stored.model)) {
			model = stored.model;
			modelResolved = true;
		} else {
			delete stored.model;
			dirty = true;
		}
	}

	let thinking: ThinkingLevel | undefined;
	let thinkingResolved = false;
	if (stored.thinking === INHERIT) {
		thinkingResolved = true;
	} else if (stored.thinking && isThinkingLevel(stored.thinking)) {
		thinking = stored.thinking;
		thinkingResolved = true;
	}

	if (ctx.hasUI && (!modelResolved || !thinkingResolved)) {
		if (!modelResolved) {
			const pickedModel = await pickAgentModel(ctx, agent.name, stored.model);
			if (pickedModel !== null) {
				const pickedThinking = await pickAgentThinking(
					ctx,
					agent.name,
					stored.thinking,
					pickedModel === INHERIT ? undefined : pickedModel,
				);
				store[agent.name] = { model: pickedModel, thinking: pickedThinking ?? INHERIT };
				dirty = true;
				model = pickedModel === INHERIT ? undefined : pickedModel;
				thinking = pickedThinking === null || pickedThinking === INHERIT ? undefined : pickedThinking;
			}
		} else {
			const pickedThinking = await pickAgentThinking(ctx, agent.name, stored.thinking, model);
			store[agent.name] = { ...store[agent.name], thinking: pickedThinking ?? INHERIT };
			dirty = true;
			thinking = pickedThinking === null || pickedThinking === INHERIT ? undefined : pickedThinking;
		}
	}

	if (dirty) saveModelStore();
	// "inherit" (and an unresolved headless run) must follow the dispatching
	// session's model, not whatever default a fresh child process would pick.
	return { model: model ?? sessionModelRef(ctx), thinking: thinking ?? ctx.thinkingLevel };
}

function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	return `${(count / 1000000).toFixed(1)}M`;
}

/** `< 60s → "42s"`, otherwise zero-padded `MMmSSs` — same shape as the main status bar. */
function formatDuration(ms: number): string {
	const totalSeconds = Math.max(0, Math.round(ms / 1000));
	if (totalSeconds < 60) return `${totalSeconds}s`;
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return `${String(minutes).padStart(2, "0")}m${String(seconds).padStart(2, "0")}s`;
}

type ThemeFg = (color: any, text: string) => string;

/**
 * The dim usage line under a subagent result, laid out like the main status bar:
 * glyph-prefixed global stats joined by two spaces, model (and its thinking
 * effort, as `model • level`) last.
 */
function formatUsageStats(
	usage: {
		input: number;
		output: number;
		cacheRead: number;
		cacheWrite: number;
		cost: number;
		contextTokens?: number;
		contextWindow?: number;
		turns?: number;
	},
	model: string | undefined,
	fg: ThemeFg,
	durationMs?: number,
): string {
	const items: string[] = [];
	const dim = (text: string) => fg("dim", text);

	if (durationMs !== undefined) items.push(dim(`⏳ ${formatDuration(durationMs)}`));

	if (usage.contextTokens && usage.contextTokens > 0) {
		const window = usage.contextWindow && usage.contextWindow > 0 ? usage.contextWindow : undefined;
		const label = window
			? `${formatTokens(usage.contextTokens)}/${formatTokens(window)}`
			: formatTokens(usage.contextTokens);
		const percent = window ? (usage.contextTokens / window) * 100 : undefined;
		const colorKey = percent === undefined ? "dim" : percent > 90 ? "error" : percent > 70 ? "warning" : "dim";
		items.push(fg(colorKey, `💬 ${label}`));
	}

	if (usage.cost) items.push(dim(`🪙 $${usage.cost.toFixed(3)}`));
	if (usage.turns) items.push(dim(`${usage.turns} turn${usage.turns > 1 ? "s" : ""}`));

	const tokens: string[] = [];
	if (usage.input) tokens.push(`↑${formatTokens(usage.input)}`);
	if (usage.output) tokens.push(`↓${formatTokens(usage.output)}`);
	if (tokens.length > 0) items.push(dim(tokens.join(" ")));

	if (usage.cacheRead) items.push(dim(`R${formatTokens(usage.cacheRead)}`));
	if (usage.cacheWrite) items.push(dim(`W${formatTokens(usage.cacheWrite)}`));

	if (model) items.push(dim(model));

	return items.join("  ");
}

function formatToolCall(
	toolName: string,
	args: Record<string, unknown>,
	themeFg: (color: any, text: string) => string,
): string {
	const shortenPath = (p: string) => {
		const home = os.homedir();
		return p.startsWith(home) ? `~${p.slice(home.length)}` : p;
	};

	switch (toolName) {
		case "bash": {
			const command = (args.command as string) || "...";
			const preview = command.length > 60 ? `${command.slice(0, 60)}...` : command;
			return themeFg("muted", "$ ") + themeFg("toolOutput", preview);
		}
		case "read": {
			const rawPath = (args.file_path || args.path || "...") as string;
			const filePath = shortenPath(rawPath);
			const lineRange = formatReadLineRange(args.offset, args.limit);
			let text = themeFg("accent", filePath);
			if (lineRange) {
				text += themeFg("warning", lineRange);
			}
			return themeFg("muted", "read ") + text;
		}
		case "write": {
			const rawPath = (args.file_path || args.path || "...") as string;
			const filePath = shortenPath(rawPath);
			const content = (args.content || "") as string;
			const lines = content.split("\n").length;
			let text = themeFg("muted", "write ") + themeFg("accent", filePath);
			if (lines > 1) text += themeFg("dim", ` (${lines} lines)`);
			return text;
		}
		case "edit": {
			const rawPath = (args.file_path || args.path || "...") as string;
			return themeFg("muted", "edit ") + themeFg("accent", shortenPath(rawPath));
		}
		case "ls": {
			const rawPath = (args.path || ".") as string;
			return themeFg("muted", "ls ") + themeFg("accent", shortenPath(rawPath));
		}
		case "find": {
			const pattern = (args.pattern || "*") as string;
			const rawPath = (args.path || ".") as string;
			return themeFg("muted", "find ") + themeFg("accent", pattern) + themeFg("dim", ` in ${shortenPath(rawPath)}`);
		}
		case "grep": {
			const pattern = (args.pattern || "") as string;
			const rawPath = (args.path || ".") as string;
			return (
				themeFg("muted", "grep ") +
				themeFg("accent", `/${pattern}/`) +
				themeFg("dim", ` in ${shortenPath(rawPath)}`)
			);
		}
		default: {
			const argsStr = JSON.stringify(args);
			const preview = argsStr.length > 50 ? `${argsStr.slice(0, 50)}...` : argsStr;
			return themeFg("accent", toolName) + themeFg("dim", ` ${preview}`);
		}
	}
}

interface UsageStats {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	/** Total cost across the child's turns. */
	cost: number;
	/** Cost components, accumulated alongside {@link cost} for usage records. */
	costInput: number;
	costOutput: number;
	costCacheRead: number;
	costCacheWrite: number;
	contextTokens: number;
	/** Context window of the child's model, when it can be resolved. */
	contextWindow?: number;
	turns: number;
}

function emptyUsage(): UsageStats {
	return {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		cost: 0,
		costInput: 0,
		costOutput: 0,
		costCacheRead: 0,
		costCacheWrite: 0,
		contextTokens: 0,
		turns: 0,
	};
}

interface SingleResult {
	agent: string;
	agentSource: "user" | "project" | "unknown";
	task: string;
	exitCode: number;
	messages: Message[];
	stderr: string;
	usage: UsageStats;
	model?: string;
	/** Provider the child actually used, for usage records. */
	provider?: string;
	thinking?: string;
	/** Wall clock of the child process, for the live ⏳ timer. */
	startedAt?: number;
	finishedAt?: number;
	stopReason?: string;
	errorMessage?: string;
	/** Set when the dispatch was aborted; partial output is still reported. */
	aborted?: boolean;
	/** Signal that terminated the child, when it did not exit on its own. */
	terminationSignal?: NodeJS.Signals;
	step?: number;
}

interface SubagentDetails {
	mode: "single" | "parallel" | "chain";
	agentScope: AgentScope;
	projectAgentsDir: string | null;
	results: SingleResult[];
}

function getFinalOutput(messages: Message[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		const msg = messages[i];
		if (msg.role === "assistant") {
			for (const part of msg.content) {
				if (part.type === "text") return part.text;
			}
		}
	}
	return "";
}

function isFailedResult(result: SingleResult): boolean {
	return (
		result.aborted === true || result.exitCode !== 0 || result.stopReason === "error" || result.stopReason === "aborted"
	);
}

/** `model • thinking` label for the usage line, matching the main status bar. */
function modelLabel(result: SingleResult): string | undefined {
	if (!result.model) return undefined;
	return result.thinking ? `${result.model} • ${result.thinking}` : result.model;
}

/** Elapsed time for one result. */
function resultDurationMs(result: SingleResult): number | undefined {
	if (result.startedAt === undefined) return undefined;
	return (result.finishedAt ?? Date.now()) - result.startedAt;
}

/** Wall clock across a chain or parallel batch, from the earliest start to the latest end. */
function batchDurationMs(results: SingleResult[], fallbackMs?: number): number | undefined {
	const started = results.map((r) => r.startedAt).filter((t): t is number => t !== undefined);
	if (started.length === 0) return fallbackMs;
	const start = Math.min(...started);
	// While any step is still running the batch is still running, so the total keeps ticking.
	const running = results.some((r) => r.startedAt !== undefined && r.finishedAt === undefined);
	const end = running ? Date.now() : Math.max(...results.map((r) => r.finishedAt ?? start));
	return end - start;
}

/** Everything known about why a child failed, labelled and deduplicated. */
function getFailureEvidence(result: SingleResult): string {
	const evidence: string[] = [];
	const seen = new Set<string>();
	const add = (label: string, value: string | undefined) => {
		const text = value?.trim();
		if (!text || seen.has(text)) return;
		seen.add(text);
		evidence.push(`${label}: ${text}`);
	};

	add("Error", result.errorMessage);
	add("Signal", result.terminationSignal);
	add("stderr", result.stderr);
	add("Assistant output", getFinalOutput(result.messages));
	return evidence.join("\n\n") || "(no output)";
}

/** One-line failure summary, in priority order. */
function getFailureSummary(result: SingleResult): string {
	return (
		result.errorMessage?.trim() ||
		(result.terminationSignal ? `Terminated by signal ${result.terminationSignal}` : "") ||
		result.stderr.trim() ||
		getFinalOutput(result.messages) ||
		"(no output)"
	);
}

function getResultOutput(result: SingleResult): string {
	return isFailedResult(result) ? getFailureEvidence(result) : getFinalOutput(result.messages) || "(no output)";
}

function truncateParallelOutput(output: string): string {
	const byteLength = Buffer.byteLength(output, "utf8");
	if (byteLength <= PER_TASK_OUTPUT_CAP) return output;

	let truncated = output.slice(0, PER_TASK_OUTPUT_CAP);
	while (Buffer.byteLength(truncated, "utf8") > PER_TASK_OUTPUT_CAP) {
		truncated = truncated.slice(0, -1);
	}
	return `${truncated}\n\n[Output truncated: ${byteLength - Buffer.byteLength(truncated, "utf8")} bytes omitted. Full output preserved in tool details.]`;
}

/** Cap single/chain output at pi's default read budget (50 KB / 2 000 lines). */
function truncateModelOutput(output: string): string {
	const initial = truncateHead(output);
	if (!initial.truncated) return output;

	const body = truncateHead(output, {
		maxLines: DEFAULT_MAX_LINES - 2,
		maxBytes: DEFAULT_MAX_BYTES - TRUNCATION_NOTICE_RESERVE,
	});
	const omittedBytes = initial.totalBytes - body.outputBytes;
	const notice = `[Output truncated: ${omittedBytes} bytes omitted. Full output preserved in tool details.]`;
	return body.content ? `${body.content}\n\n${notice}` : notice;
}

type DisplayItem = { type: "text"; text: string } | { type: "toolCall"; name: string; args: Record<string, any> };

function getDisplayItems(messages: Message[]): DisplayItem[] {
	const items: DisplayItem[] = [];
	for (const msg of messages) {
		if (msg.role === "assistant") {
			for (const part of msg.content) {
				if (part.type === "text") items.push({ type: "text", text: part.text });
				else if (part.type === "toolCall") items.push({ type: "toolCall", name: part.name, args: part.arguments });
			}
		}
	}
	return items;
}

async function mapWithConcurrencyLimit<TIn, TOut>(
	items: TIn[],
	concurrency: number,
	fn: (item: TIn, index: number) => Promise<TOut>,
): Promise<TOut[]> {
	if (items.length === 0) return [];
	const limit = Math.max(1, Math.min(concurrency, items.length));
	const results: TOut[] = new Array(items.length);
	let nextIndex = 0;
	const workers = new Array(limit).fill(null).map(async () => {
		while (true) {
			const current = nextIndex++;
			if (current >= items.length) return;
			results[current] = await fn(items[current], current);
		}
	});
	await Promise.all(workers);
	return results;
}

async function writePromptToTempFile(agentName: string, prompt: string): Promise<{ dir: string; filePath: string }> {
	const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pi-subagent-"));
	const safeName = agentName.replace(/[^\w.-]+/g, "_");
	const filePath = path.join(tmpDir, `prompt-${safeName}.md`);
	await withFileMutationQueue(filePath, async () => {
		await fs.promises.writeFile(filePath, prompt, { encoding: "utf-8", mode: 0o600 });
	});
	return { dir: tmpDir, filePath };
}

function getPiInvocation(args: string[]): { command: string; args: string[] } {
	const currentScript = process.argv[1];
	// Bun-compiled binaries report their embedded entry as argv[1]: "/$bunfs/root/..." on
	// POSIX and "B:/~BUN/root/..." on Windows. fs.existsSync() resolves these inside Bun.
	const isBunVirtualScript =
		currentScript !== undefined &&
		(currentScript.startsWith("/$bunfs/root/") || /^[A-Za-z]:[\\/]~BUN[\\/]root[\\/]/.test(currentScript));
	if (currentScript && !isBunVirtualScript && fs.existsSync(currentScript)) {
		return { command: process.execPath, args: [currentScript, ...args] };
	}

	const execName = path.basename(process.execPath).toLowerCase();
	const isGenericRuntime = /^(node|bun)(\.exe)?$/.test(execName);
	if (!isGenericRuntime) {
		return { command: process.execPath, args };
	}

	return { command: "pi", args };
}

type OnUpdateCallback = (partial: AgentToolResult<SubagentDetails>) => void;

interface ProcessOutcome {
	code: number | null;
	signal: NodeJS.Signals | null;
	spawnError?: Error;
	aborted: boolean;
}

/** Session usage sink, set at registration: reports child spend to the footer and /session. */
let appendUsageRecord:
	| ((record: { kind: string; provider: string; model: string; usage: Usage; note?: string }) => void)
	| undefined;

/** Record a finished child's spend so the session footer and /session stats count it. */
function recordChildUsage(result: SingleResult): void {
	const usage = result.usage;
	if (!appendUsageRecord || !result.provider || !result.model) return;
	if (usage.input === 0 && usage.output === 0 && usage.cacheRead === 0 && usage.cacheWrite === 0) return;
	appendUsageRecord({
		kind: "subagent",
		provider: result.provider,
		model: result.model,
		note: result.agent,
		usage: {
			input: usage.input,
			output: usage.output,
			cacheRead: usage.cacheRead,
			cacheWrite: usage.cacheWrite,
			totalTokens: usage.contextTokens,
			cost: {
				input: usage.costInput,
				output: usage.costOutput,
				cacheRead: usage.costCacheRead,
				cacheWrite: usage.costCacheWrite,
				total: usage.cost,
			},
		},
	});
}

async function runSingleAgent(
	ctx: ExtensionContext,
	choice: ResolvedChoice,
	agents: AgentConfig[],
	agentName: string,
	task: string,
	cwd: string | undefined,
	step: number | undefined,
	signal: AbortSignal | undefined,
	onUpdate: OnUpdateCallback | undefined,
	makeDetails: (results: SingleResult[]) => SubagentDetails,
): Promise<SingleResult> {
	const agent = agents.find((a) => a.name === agentName);

	if (!agent) {
		const available = agents.map((a) => `"${a.name}"`).join(", ") || "none";
		return {
			agent: agentName,
			agentSource: "unknown",
			task,
			exitCode: 1,
			messages: [],
			stderr: `Unknown agent: "${agentName}". Available agents: ${available}.`,
			usage: emptyUsage(),
			step,
		};
	}

	const args: string[] = ["--mode", "json", "-p", "--no-session"];
	if (choice.model) args.push("--model", choice.model);
	if (choice.thinking) args.push("--thinking", choice.thinking);
	if (agent.tools && agent.tools.length > 0) args.push("--tools", agent.tools.join(","));
	// A subagent must not delegate further: that would give the same model a
	// second, invisible layer of context and make cost and progress unreadable.
	args.push("--exclude-tools", "subagent");

	let tmpPromptDir: string | null = null;
	let tmpPromptPath: string | null = null;

	const currentResult: SingleResult = {
		agent: agentName,
		agentSource: agent.source,
		task,
		exitCode: 0,
		messages: [],
		stderr: "",
		usage: emptyUsage(),
		model: choice.model,
		thinking: choice.thinking,
		step,
		startedAt: Date.now(),
	};

	const emitUpdate = () => {
		if (onUpdate) {
			onUpdate({
				content: [{ type: "text", text: getFinalOutput(currentResult.messages) || "(running...)" }],
				details: makeDetails([currentResult]),
			});
		}
	};

	// The child only reports whole messages and tool results, so the usage line would
	// freeze during a long model call. Tick once a second while it runs.
	const ticker = setInterval(() => {
		if (currentResult.finishedAt !== undefined) return;
		try {
			emitUpdate();
		} catch {
			// A display-only tick must never take the subagent run down with it.
		}
	}, 1000);

	try {
		// Abort before the child even starts: nothing to preserve, nothing to spawn.
		if (signal?.aborted) {
			currentResult.aborted = true;
			currentResult.exitCode = 1;
			currentResult.errorMessage = "Subagent was aborted before starting";
			currentResult.startedAt = undefined;
			return currentResult;
		}

		if (agent.systemPrompt.trim()) {
			const tmp = await writePromptToTempFile(agent.name, agent.systemPrompt);
			tmpPromptDir = tmp.dir;
			tmpPromptPath = tmp.filePath;
			args.push("--append-system-prompt", tmpPromptPath);
		}

		args.push(`Task: ${task}`);

		if (signal?.aborted) {
			currentResult.aborted = true;
			currentResult.exitCode = 1;
			currentResult.errorMessage = "Subagent was aborted before starting";
			return currentResult;
		}

		let wasAborted = false;

		const outcome = await new Promise<ProcessOutcome>((resolve) => {
			const invocation = getPiInvocation(args);
			let exited = false;
			let killTimer: ReturnType<typeof setTimeout> | undefined;
			const proc = spawn(invocation.command, invocation.args, {
				cwd: cwd ?? ctx.cwd,
				shell: false,
				stdio: ["ignore", "pipe", "pipe"],
			});
			let buffer = "";

			const processLine = (line: string) => {
				if (!line.trim()) return;
				let event: JsonAgentSessionEvent;
				try {
					event = JSON.parse(line) as JsonAgentSessionEvent;
				} catch {
					return;
				}
				if (event.type !== "message_end") return;
				const eventMessage = event.message;
				if (
					eventMessage.role !== "user" &&
					eventMessage.role !== "assistant" &&
				eventMessage.role !== "toolResult"
				) {
					return;
				}
				const msg = eventMessage as Message;
				currentResult.messages.push(msg);

				if (msg.role === "assistant") {
					currentResult.usage.turns++;
					const usage = msg.usage;
					if (usage) {
						currentResult.usage.input += usage.input || 0;
						currentResult.usage.output += usage.output || 0;
						currentResult.usage.cacheRead += usage.cacheRead || 0;
						currentResult.usage.cacheWrite += usage.cacheWrite || 0;
						currentResult.usage.cost += usage.cost?.total || 0;
						currentResult.usage.costInput += usage.cost?.input || 0;
						currentResult.usage.costOutput += usage.cost?.output || 0;
						currentResult.usage.costCacheRead += usage.cost?.cacheRead || 0;
						currentResult.usage.costCacheWrite += usage.cost?.cacheWrite || 0;
						currentResult.usage.contextTokens = usage.totalTokens || 0;
					}
					// The child reports the model it actually used; prefer that over the
					// requested `provider/id` so the line shows a bare id like the footer.
					if (msg.model) currentResult.model = msg.model;
					if (msg.provider) currentResult.provider = msg.provider;
					if (currentResult.usage.contextWindow === undefined && msg.provider && msg.model) {
						currentResult.usage.contextWindow = ctx.modelRegistry.find(
							msg.provider,
							msg.model,
						)?.contextWindow;
					}
					if (msg.stopReason) currentResult.stopReason = msg.stopReason;
					if (msg.errorMessage) currentResult.errorMessage = msg.errorMessage;
				}
				emitUpdate();
			};

			proc.stdout.on("data", (data) => {
				buffer += data.toString();
				const lines = buffer.split("\n");
				buffer = lines.pop() || "";
				for (const line of lines) processLine(line);
			});

			proc.stderr.on("data", (data) => {
				currentResult.stderr += data.toString();
			});

			// SIGTERM first; escalate to SIGKILL only if the child has not exited.
			const killProc = () => {
				if (exited || proc.exitCode !== null || proc.signalCode !== null) return;
				wasAborted = true;
				if (!proc.kill("SIGTERM")) return;
				killTimer = setTimeout(() => {
					if (!exited) proc.kill("SIGKILL");
				}, 5000);
			};

			proc.on("exit", () => {
				exited = true;
			});

			proc.on("close", (code, terminationSignal) => {
				if (killTimer) clearTimeout(killTimer);
				if (signal) signal.removeEventListener("abort", killProc);
				if (buffer.trim()) processLine(buffer);
				resolve({ code, signal: terminationSignal, aborted: wasAborted });
			});

			proc.on("error", (error) => {
				if (killTimer) clearTimeout(killTimer);
				if (signal) signal.removeEventListener("abort", killProc);
				resolve({
					code: null,
					signal: null,
					spawnError: error instanceof Error ? error : new Error(String(error)),
					aborted: wasAborted,
				});
			});

			if (signal) {
				if (signal.aborted) killProc();
				signal.addEventListener("abort", killProc, { once: true });
			}
		});

		currentResult.finishedAt = Date.now();
		if (outcome.spawnError) {
			currentResult.exitCode = 1;
			currentResult.errorMessage = `Failed to spawn subagent: ${outcome.spawnError.message}`;
		} else {
			// A null exit code means the child died from a signal: that is a failure.
			currentResult.exitCode = outcome.code ?? 1;
			if (outcome.signal) currentResult.terminationSignal = outcome.signal;
		}
		if (outcome.aborted) {
			currentResult.aborted = true;
			currentResult.errorMessage ||= "Subagent was aborted";
		} else if (outcome.signal) {
			currentResult.errorMessage ||= `Subagent terminated by signal ${outcome.signal}`;
		} else if (currentResult.exitCode !== 0) {
			currentResult.errorMessage ||= `Subagent exited with code ${currentResult.exitCode}`;
		}
		recordChildUsage(currentResult);
		return currentResult;
	} finally {
		clearInterval(ticker);
		currentResult.finishedAt ??= Date.now();
		if (tmpPromptPath)
			try {
				fs.unlinkSync(tmpPromptPath);
			} catch {
				/* ignore */
			}
		if (tmpPromptDir)
			try {
				fs.rmdirSync(tmpPromptDir);
			} catch {
				/* ignore */
			}
	}
}

const TaskItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task to delegate to the agent" }),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process" })),
});

const ChainItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task with optional {previous} placeholder for prior output" }),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process" })),
});

const AgentScopeSchema = StringEnum(["user", "project", "both"] as const, {
	description: 'Which agent directories to use. Default: "user". Use "both" to include project-local agents.',
	default: "user",
});

const SubagentParams = Type.Object({
	agent: Type.Optional(Type.String({ description: "Name of the agent to invoke (for single mode)" })),
	task: Type.Optional(Type.String({ description: "Task to delegate (for single mode)" })),
	model: Type.Optional(
		Type.String({
			description:
				'Explicit model for every step as "provider/id". Omit it so the user\'s remembered per-agent choice (or an interactive pick) is used.',
		}),
	),
	tasks: Type.Optional(Type.Array(TaskItem, { description: "Array of {agent, task} for parallel execution" })),
	chain: Type.Optional(Type.Array(ChainItem, { description: "Array of {agent, task} for sequential execution" })),
	agentScope: Type.Optional(AgentScopeSchema),
	confirmProjectAgents: Type.Optional(
		Type.Boolean({ description: "Prompt before running project-local agents. Default: true.", default: true }),
	),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process (single mode)" })),
});

export default function (pi: ExtensionAPI) {
	appendUsageRecord = (record) => pi.appendUsage(record);

	pi.registerTool({
		name: "subagent",
		label: "Subagent",
		description: [
			"Delegate work to a subagent that runs in an isolated context window and reports back one final answer.",
			"Agents: `smart` for judgement work (specs, architecture, plans, hard diagnosis); `fast` for executing well-specified work (plan stages, mechanical refactors, tests); `reviewer` for reviewing completed work against its goal and reporting findings.",
			"Modes: single (agent + task), parallel (tasks array), chain (sequential with {previous} placeholder).",
			"Each agent's model and thinking effort are chosen by the user interactively and remembered; omit `model` unless the user explicitly asks for a specific model.",
			`Default agent scope is "user" (from ${path.join(getAgentDir(), "agents")}).`,
			`To enable project-local agents in ${CONFIG_DIR_NAME}/agents, set agentScope: "both" (or "project").`,
		].join(" "),
		parameters: SubagentParams,

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const agentScope: AgentScope = params.agentScope ?? "user";
			const discovery = discoverAgents(ctx.cwd, agentScope);
			const agents = discovery.agents;
			const confirmProjectAgents = params.confirmProjectAgents ?? true;

			const requestedAgentNames = new Set<string>();
			if (params.chain) for (const step of params.chain) requestedAgentNames.add(step.agent);
			if (params.tasks) for (const t of params.tasks) requestedAgentNames.add(t.agent);
			if (params.agent) requestedAgentNames.add(params.agent);
			const explicitModel = params.model?.trim() || undefined;

			const hasChain = (params.chain?.length ?? 0) > 0;
			const hasTasks = (params.tasks?.length ?? 0) > 0;
			const hasSingle = Boolean(params.agent && params.task);
			const modeCount = Number(hasChain) + Number(hasTasks) + Number(hasSingle);

			const makeDetails =
				(mode: "single" | "parallel" | "chain") =>
				(results: SingleResult[]): SubagentDetails => ({
					mode,
					agentScope,
					projectAgentsDir: discovery.projectAgentsDir,
					results,
				});

			if (modeCount !== 1) {
				const available = agents.map((a) => `${a.name} (${a.source})`).join(", ") || "none";
				return {
					content: [
						{
							type: "text",
							text: `Invalid parameters. Provide exactly one mode.\nAvailable agents: ${available}`,
						},
					],
					details: makeDetails("single")([]),
					isError: true,
				};
			}

			if (
				(agentScope === "project" || agentScope === "both") &&
				confirmProjectAgents &&
				ctx.hasUI &&
				!ctx.isProjectTrusted()
			) {
				const projectAgentsRequested = Array.from(requestedAgentNames)
					.map((name) => agents.find((a) => a.name === name))
					.filter((a): a is AgentConfig => a?.source === "project");

				if (projectAgentsRequested.length > 0) {
					const names = projectAgentsRequested.map((a) => a.name).join(", ");
					const dir = discovery.projectAgentsDir ?? "(unknown)";
					const ok = await ctx.ui.confirm(
						"Run project-local agents?",
						`Agents: ${names}\nSource: ${dir}\n\nProject agents are repo-controlled. Only continue for trusted repositories.`,
					);
					if (!ok)
						return {
							content: [{ type: "text", text: "Canceled: project-local agents not approved." }],
							details: makeDetails(hasChain ? "chain" : hasTasks ? "parallel" : "single")([]),
						};
				}
			}

			// Resolve every model and thinking level before running: picking is
			// interactive, so doing it once per agent keeps chains and parallel runs
			// to one pair of dialogs each and never opens two dialogs at once.
			const choices = new Map<string, ResolvedChoice>();
			for (const name of requestedAgentNames) {
				const agent = agents.find((a) => a.name === name);
				if (!agent) continue;
				choices.set(name, await resolveAgentChoice(agent, explicitModel, ctx));
			}

			if (params.chain && params.chain.length > 0) {
				const results: SingleResult[] = [];
				let previousOutput = "";

				for (let i = 0; i < params.chain.length; i++) {
					const step = params.chain[i];
					const taskWithContext = step.task.replace(/\{previous\}/g, previousOutput);

					// Create update callback that includes all previous results
					const chainUpdate: OnUpdateCallback | undefined = onUpdate
						? (partial) => {
								// Combine completed results with current streaming result
								const currentResult = partial.details?.results[0];
								if (currentResult) {
									const allResults = [...results, currentResult];
									onUpdate({
										content: partial.content,
										details: makeDetails("chain")(allResults),
									});
								}
							}
						: undefined;

					const result = await runSingleAgent(
						ctx,
						choices.get(step.agent) ?? {},
						agents,
						step.agent,
						taskWithContext,
						step.cwd,
						i + 1,
						signal,
						chainUpdate,
						makeDetails("chain"),
					);
					results.push(result);

					const isError = isFailedResult(result);
					if (isError) {
						const errorMsg = getResultOutput(result);
						return {
							content: [
								{
									type: "text",
									text: truncateModelOutput(
										`Chain stopped at step ${i + 1} (${step.agent}): ${errorMsg}`,
									),
								},
							],
							details: makeDetails("chain")(results),
							isError: true,
						};
					}
					previousOutput = getFinalOutput(result.messages);
				}
				return {
					content: [
						{
							type: "text",
							text: truncateModelOutput(
								getFinalOutput(results[results.length - 1].messages) || "(no output)",
							),
						},
					],
					details: makeDetails("chain")(results),
				};
			}

			if (params.tasks && params.tasks.length > 0) {
				if (params.tasks.length > MAX_PARALLEL_TASKS)
					return {
						content: [
							{
								type: "text",
								text: `Too many parallel tasks (${params.tasks.length}). Max is ${MAX_PARALLEL_TASKS}.`,
							},
						],
						details: makeDetails("parallel")([]),
						isError: true,
					};

				// Track all results for streaming updates
				const allResults: SingleResult[] = new Array(params.tasks.length);

				// Initialize placeholder results
				for (let i = 0; i < params.tasks.length; i++) {
					allResults[i] = {
						agent: params.tasks[i].agent,
						agentSource: "unknown",
						task: params.tasks[i].task,
						exitCode: -1, // placeholder; replaced when the task starts
						messages: [],
						stderr: "",
						usage: emptyUsage(),
					};
				}

				const emitParallelUpdate = () => {
					if (onUpdate) {
						const running = allResults.filter((r) => r.finishedAt === undefined).length;
						const done = allResults.filter((r) => r.finishedAt !== undefined).length;
						onUpdate({
							content: [
								{ type: "text", text: `Parallel: ${done}/${allResults.length} done, ${running} running...` },
							],
							details: makeDetails("parallel")([...allResults]),
						});
					}
				};

				const results = await mapWithConcurrencyLimit(params.tasks, MAX_CONCURRENCY, async (t, index) => {
					const result = await runSingleAgent(
						ctx,
						choices.get(t.agent) ?? {},
						agents,
						t.agent,
						t.task,
						t.cwd,
						undefined,
						signal,
						// Per-task update callback
						(partial) => {
							if (partial.details?.results[0]) {
								allResults[index] = partial.details.results[0];
								emitParallelUpdate();
							}
						},
						makeDetails("parallel"),
					);
					allResults[index] = result;
					emitParallelUpdate();
					return result;
				});

				const successCount = results.filter((r) => !isFailedResult(r)).length;
				const summaries = results.map((r) => {
					const output = truncateParallelOutput(getResultOutput(r));
					const status = r.aborted
						? "aborted"
						: isFailedResult(r)
							? `failed${r.stopReason && r.stopReason !== "end" ? ` (${r.stopReason})` : ""}`
							: "completed";
					return `### [${r.agent}] ${status}\n\n${output}`;
				});
				return {
					content: [
						{
							type: "text",
							text: `Parallel: ${successCount}/${results.length} succeeded\n\n${summaries.join("\n\n---\n\n")}`,
						},
					],
					details: makeDetails("parallel")(results),
				};
			}

			if (params.agent && params.task) {
				const result = await runSingleAgent(
					ctx,
					choices.get(params.agent) ?? {},
					agents,
					params.agent,
					params.task,
					params.cwd,
					undefined,
					signal,
					onUpdate,
					makeDetails("single"),
				);
				const isError = isFailedResult(result);
				if (isError) {
					const errorMsg = getResultOutput(result);
					return {
						content: [
							{
								type: "text",
								text: truncateModelOutput(
									`Agent ${result.stopReason || (result.aborted ? "aborted" : "failed")}: ${errorMsg}`,
								),
							},
						],
						details: makeDetails("single")([result]),
						isError: true,
					};
				}
				return {
					content: [
						{
							type: "text",
							text: truncateModelOutput(getFinalOutput(result.messages) || "(no output)"),
						},
					],
					details: makeDetails("single")([result]),
				};
			}

			const available = agents.map((a) => `${a.name} (${a.source})`).join(", ") || "none";
			return {
				content: [{ type: "text", text: `Invalid parameters. Available agents: ${available}` }],
				details: makeDetails("single")([]),
				isError: true,
			};
		},

		renderCall(args, theme, _context) {
			const scope: AgentScope = args.agentScope ?? "user";
			if (args.chain && args.chain.length > 0) {
				let text =
					theme.fg("toolTitle", theme.bold("subagent ")) +
					theme.fg("accent", `chain (${args.chain.length} steps)`) +
					theme.fg("muted", ` [${scope}]`);
				for (let i = 0; i < Math.min(args.chain.length, 3); i++) {
					const step = args.chain[i];
					// Clean up {previous} placeholder for display
					const cleanTask = step.task.replace(/\{previous\}/g, "").trim();
					const preview = cleanTask.length > 40 ? `${cleanTask.slice(0, 40)}...` : cleanTask;
					text +=
						"\n  " +
						theme.fg("muted", `${i + 1}.`) +
						" " +
						theme.fg("accent", step.agent) +
						theme.fg("dim", ` ${preview}`);
				}
				if (args.chain.length > 3) text += `\n  ${theme.fg("muted", `... +${args.chain.length - 3} more`)}`;
				return new Text(text, 0, 0);
			}
			if (args.tasks && args.tasks.length > 0) {
				let text =
					theme.fg("toolTitle", theme.bold("subagent ")) +
					theme.fg("accent", `parallel (${args.tasks.length} tasks)`) +
					theme.fg("muted", ` [${scope}]`);
				for (const t of args.tasks.slice(0, 3)) {
					const preview = t.task.length > 40 ? `${t.task.slice(0, 40)}...` : t.task;
					text += `\n  ${theme.fg("accent", t.agent)}${theme.fg("dim", ` ${preview}`)}`;
				}
				if (args.tasks.length > 3) text += `\n  ${theme.fg("muted", `... +${args.tasks.length - 3} more`)}`;
				return new Text(text, 0, 0);
			}
			const agentName = args.agent || "...";
			const preview = args.task ? (args.task.length > 60 ? `${args.task.slice(0, 60)}...` : args.task) : "...";
			let text =
				theme.fg("toolTitle", theme.bold("subagent ")) +
				theme.fg("accent", agentName) +
				theme.fg("muted", ` [${scope}]`);
			text += `\n  ${theme.fg("dim", preview)}`;
			return new Text(text, 0, 0);
		},

		renderResult(result, { expanded }, theme, context) {
			const details = result.details as SubagentDetails | undefined;
			if (!details || details.results.length === 0) {
				const text = result.content[0];
				return new Text(text?.type === "text" ? text.text : "(no output)", 0, 0);
			}

			const mdTheme = getMarkdownTheme();

			const renderDisplayItems = (items: DisplayItem[], limit?: number) => {
				const toShow = limit ? items.slice(-limit) : items;
				const skipped = limit && items.length > limit ? items.length - limit : 0;
				let text = "";
				if (skipped > 0) text += theme.fg("muted", `... ${skipped} earlier items\n`);
				for (const item of toShow) {
					if (item.type === "text") {
						const preview = expanded ? item.text : item.text.split("\n").slice(0, 3).join("\n");
						text += `${theme.fg("toolOutput", preview)}\n`;
					} else {
						text += `${theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme))}\n`;
					}
				}
				return text.trimEnd();
			};

			if (details.mode === "single" && details.results.length === 1) {
				const r = details.results[0];
				const isError = isFailedResult(r);
				const isRunning = r.finishedAt === undefined;
				const icon = isRunning
					? theme.fg("warning", "⏳")
					: isError
						? theme.fg("error", "✗")
						: theme.fg("success", "✓");
				const displayItems = getDisplayItems(r.messages);
				const finalOutput = getFinalOutput(r.messages);

				if (expanded) {
					const container = new Container();
					let header = `${icon} ${theme.fg("toolTitle", theme.bold(r.agent))}${theme.fg("muted", ` (${r.agentSource})`)}`;
					if (isRunning) header += ` ${theme.fg("warning", "[running]")}`;
					else if (isError && r.stopReason) header += ` ${theme.fg("error", `[${r.stopReason}]`)}`;
					container.addChild(new Text(header, 0, 0));
					if (isError && r.errorMessage)
						container.addChild(new Text(theme.fg("error", `Error: ${r.errorMessage}`), 0, 0));
					if (r.terminationSignal)
						container.addChild(new Text(theme.fg("error", `Signal: ${r.terminationSignal}`), 0, 0));
					if (r.stderr.trim())
						container.addChild(new Text(theme.fg("error", `stderr: ${r.stderr.trim()}`), 0, 0));
					container.addChild(new Spacer(1));
					container.addChild(new Text(theme.fg("muted", "─── Task ───"), 0, 0));
					container.addChild(new Text(theme.fg("dim", r.task), 0, 0));
					container.addChild(new Spacer(1));
					container.addChild(new Text(theme.fg("muted", "─── Output ───"), 0, 0));
					if (displayItems.length === 0 && !finalOutput) {
						container.addChild(new Text(theme.fg("muted", "(no output)"), 0, 0));
					} else {
						for (const item of displayItems) {
							if (item.type === "toolCall")
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
						}
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}
					}
					const usageStr = formatUsageStats(
						r.usage,
						modelLabel(r),
						theme.fg.bind(theme),
						resultDurationMs(r),
					);
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(usageStr, 0, 0));
					}
					return container;
				}

				let text = `${icon} ${theme.fg("toolTitle", theme.bold(r.agent))}${theme.fg("muted", ` (${r.agentSource})`)}`;
				if (isRunning) text += ` ${theme.fg("warning", "[running]")}`;
				else if (isError && r.stopReason) text += ` ${theme.fg("error", `[${r.stopReason}]`)}`;
				if (isError && r.errorMessage) text += `\n${theme.fg("error", `Error: ${r.errorMessage}`)}`;
				else if (displayItems.length === 0)
					text += `\n${theme.fg("muted", isRunning ? "(running...)" : "(no output)")}`;
				else {
					text += `\n${renderDisplayItems(displayItems, COLLAPSED_ITEM_COUNT)}`;
					if (displayItems.length > COLLAPSED_ITEM_COUNT) text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				}
				const usageStr = formatUsageStats(r.usage, modelLabel(r), theme.fg.bind(theme), resultDurationMs(r));
				if (usageStr) text += `\n${usageStr}`;
				return new Text(text, 0, 0);
			}

			const aggregateUsage = (results: SingleResult[]) => {
				const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 };
				for (const r of results) {
					total.input += r.usage.input;
					total.output += r.usage.output;
					total.cacheRead += r.usage.cacheRead;
					total.cacheWrite += r.usage.cacheWrite;
					total.cost += r.usage.cost;
					total.turns += r.usage.turns;
				}
				return total;
			};

			if (details.mode === "chain") {
				const successCount = details.results.filter((r) => r.finishedAt !== undefined && !isFailedResult(r)).length;
				const hasActive = details.results.some((r) => r.finishedAt === undefined);
				let icon = theme.fg("error", "✗");
				if (hasActive) icon = theme.fg("warning", "⏳");
				else if (successCount === details.results.length) icon = theme.fg("success", "✓");

				if (expanded) {
					const container = new Container();
					container.addChild(
						new Text(
							icon +
								" " +
								theme.fg("toolTitle", theme.bold("chain ")) +
								theme.fg("accent", `${successCount}/${details.results.length} steps`),
							0,
							0,
						),
					);

					for (const r of details.results) {
						const rIcon =
							r.finishedAt === undefined
								? theme.fg("warning", "⏳")
								: isFailedResult(r)
									? theme.fg("error", "✗")
									: theme.fg("success", "✓");
						const displayItems = getDisplayItems(r.messages);
						const finalOutput = getFinalOutput(r.messages);

						container.addChild(new Spacer(1));
						container.addChild(
							new Text(
								`${theme.fg("muted", `─── Step ${r.step}: `) + theme.fg("accent", r.agent)} ${rIcon}`,
								0,
								0,
							),
						);
						container.addChild(new Text(theme.fg("muted", "Task: ") + theme.fg("dim", r.task), 0, 0));
						if (isFailedResult(r) && r.errorMessage)
							container.addChild(new Text(theme.fg("error", `Error: ${r.errorMessage}`), 0, 0));
						if (r.terminationSignal)
							container.addChild(new Text(theme.fg("error", `Signal: ${r.terminationSignal}`), 0, 0));
						if (r.stderr.trim())
							container.addChild(new Text(theme.fg("error", `stderr: ${r.stderr.trim()}`), 0, 0));

						// Show tool calls
						for (const item of displayItems) {
							if (item.type === "toolCall") {
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
							}
						}

						// Show final output as markdown
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}

						const stepUsage = formatUsageStats(
							r.usage,
							modelLabel(r),
							theme.fg.bind(theme),
							resultDurationMs(r),
						);
						if (stepUsage) container.addChild(new Text(stepUsage, 0, 0));
					}

					const usageStr = formatUsageStats(
						aggregateUsage(details.results),
						undefined,
						theme.fg.bind(theme),
						batchDurationMs(details.results, context.durationMs),
					);
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("dim", "Total: ") + usageStr, 0, 0));
					}
					return container;
				}

				// Collapsed view
				let text =
					icon +
					" " +
					theme.fg("toolTitle", theme.bold("chain ")) +
					theme.fg("accent", `${successCount}/${details.results.length} steps`);
				for (const r of details.results) {
					const rIcon =
						r.finishedAt === undefined
							? theme.fg("warning", "⏳")
							: isFailedResult(r)
								? theme.fg("error", "✗")
								: theme.fg("success", "✓");
					const displayItems = getDisplayItems(r.messages);
					text += `\n\n${theme.fg("muted", `─── Step ${r.step}: `)}${theme.fg("accent", r.agent)} ${rIcon}`;
					if (displayItems.length === 0) {
						const failed = isFailedResult(r);
						const summary = failed ? getFailureSummary(r) : "(no output)";
						text += `\n${theme.fg(failed ? "error" : "muted", summary)}`;
					} else text += `\n${renderDisplayItems(displayItems, 5)}`;
					if (r.finishedAt === undefined) {
						const stepUsage = formatUsageStats(
							r.usage,
							modelLabel(r),
							theme.fg.bind(theme),
							resultDurationMs(r),
						);
						if (stepUsage) text += `\n${stepUsage}`;
					}
				}
				const usageStr = formatUsageStats(
					aggregateUsage(details.results),
					undefined,
					theme.fg.bind(theme),
					batchDurationMs(details.results, context.durationMs),
				);
				if (usageStr) text += `\n\n${theme.fg("dim", "Total: ") + usageStr}`;
				text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				return new Text(text, 0, 0);
			}

			if (details.mode === "parallel") {
				const running = details.results.filter((r) => r.finishedAt === undefined).length;
				const successCount = details.results.filter(
					(r) => r.finishedAt !== undefined && !isFailedResult(r),
				).length;
				const failCount = details.results.filter(
					(r) => r.finishedAt !== undefined && isFailedResult(r),
				).length;
				const isRunning = running > 0;
				const icon = isRunning
					? theme.fg("warning", "⏳")
					: failCount > 0
						? theme.fg("warning", "◐")
						: theme.fg("success", "✓");
				const status = isRunning
					? `${successCount + failCount}/${details.results.length} done, ${running} running`
					: `${successCount}/${details.results.length} tasks`;

				if (expanded && !isRunning) {
					const container = new Container();
					container.addChild(
						new Text(
							`${icon} ${theme.fg("toolTitle", theme.bold("parallel "))}${theme.fg("accent", status)}`,
							0,
							0,
						),
					);

					for (const r of details.results) {
						const rIcon =
							r.finishedAt === undefined
								? theme.fg("warning", "⏳")
								: isFailedResult(r)
									? theme.fg("error", "✗")
									: theme.fg("success", "✓");
						const displayItems = getDisplayItems(r.messages);
						const finalOutput = getFinalOutput(r.messages);

						container.addChild(new Spacer(1));
						container.addChild(
							new Text(`${theme.fg("muted", "─── ") + theme.fg("accent", r.agent)} ${rIcon}`, 0, 0),
						);
						container.addChild(new Text(theme.fg("muted", "Task: ") + theme.fg("dim", r.task), 0, 0));
						if (isFailedResult(r) && r.errorMessage)
							container.addChild(new Text(theme.fg("error", `Error: ${r.errorMessage}`), 0, 0));
						if (r.terminationSignal)
							container.addChild(new Text(theme.fg("error", `Signal: ${r.terminationSignal}`), 0, 0));
						if (r.stderr.trim())
							container.addChild(new Text(theme.fg("error", `stderr: ${r.stderr.trim()}`), 0, 0));

						// Show tool calls
						for (const item of displayItems) {
							if (item.type === "toolCall") {
								container.addChild(
									new Text(
										theme.fg("muted", "→ ") + formatToolCall(item.name, item.args, theme.fg.bind(theme)),
										0,
										0,
									),
								);
							}
						}

						// Show final output as markdown
						if (finalOutput) {
							container.addChild(new Spacer(1));
							container.addChild(new Markdown(finalOutput.trim(), 0, 0, mdTheme));
						}

						const taskUsage = formatUsageStats(
							r.usage,
							modelLabel(r),
							theme.fg.bind(theme),
							resultDurationMs(r),
						);
						if (taskUsage) container.addChild(new Text(taskUsage, 0, 0));
					}

					const usageStr = formatUsageStats(
						aggregateUsage(details.results),
						undefined,
						theme.fg.bind(theme),
						batchDurationMs(details.results, context.durationMs),
					);
					if (usageStr) {
						container.addChild(new Spacer(1));
						container.addChild(new Text(theme.fg("dim", "Total: ") + usageStr, 0, 0));
					}
					return container;
				}

				// Collapsed view (or still running)
				let text = `${icon} ${theme.fg("toolTitle", theme.bold("parallel "))}${theme.fg("accent", status)}`;
				for (const r of details.results) {
					const rIcon =
						r.finishedAt === undefined
							? theme.fg("warning", "⏳")
							: isFailedResult(r)
								? theme.fg("error", "✗")
								: theme.fg("success", "✓");
					const displayItems = getDisplayItems(r.messages);
					text += `\n\n${theme.fg("muted", "─── ")}${theme.fg("accent", r.agent)} ${rIcon}`;
					if (displayItems.length === 0) {
						const failed = isFailedResult(r);
						const summary =
							r.finishedAt === undefined ? "(running...)" : failed ? getFailureSummary(r) : "(no output)";
						text += `\n${theme.fg(failed && r.finishedAt !== undefined ? "error" : "muted", summary)}`;
					} else text += `\n${renderDisplayItems(displayItems, 5)}`;
					if (isRunning) {
						const taskUsage = formatUsageStats(
							r.usage,
							modelLabel(r),
							theme.fg.bind(theme),
							resultDurationMs(r),
						);
						if (taskUsage) text += `\n${taskUsage}`;
					}
				}
				if (!isRunning) {
					const usageStr = formatUsageStats(
						aggregateUsage(details.results),
						undefined,
						theme.fg.bind(theme),
						batchDurationMs(details.results, context.durationMs),
					);
					if (usageStr) text += `\n\n${theme.fg("dim", "Total: ") + usageStr}`;
				}
				if (!expanded) text += `\n${theme.fg("muted", "(Ctrl+O to expand)")}`;
				return new Text(text, 0, 0);
			}

			const text = result.content[0];
			return new Text(text?.type === "text" ? text.text : "(no output)", 0, 0);
		},
	});

	pi.registerCommand("subagent-models", {
		description: "Choose the model and thinking effort for each subagent (smart, fast, reviewer)",
		handler: async (args, ctx) => {
			const { agents } = discoverAgents(ctx.cwd, "user");
			const requested = args.trim();
			const targets = requested ? agents.filter((a) => a.name === requested) : agents;

			if (targets.length === 0) {
				const available = agents.map((a) => a.name).join(", ") || "none";
				ctx.ui.notify(`Unknown subagent "${requested}". Available: ${available}`, "error");
				return;
			}

			const store = loadModelStore();
			let changed = false;

			for (const agent of targets) {
				if (agent.model) {
					ctx.ui.notify(`${agent.name} is pinned to ${agent.model} in ${agent.filePath}`, "warning");
					continue;
				}

				const current = store[agent.name] ?? {};

				const pickedModel = await pickAgentModel(ctx, agent.name, current.model);
				if (pickedModel === null) continue;

				// Escape on the thinking picker keeps "inherit" rather than discarding
				// the model just chosen.
				const pickedThinking =
					(await pickAgentThinking(
						ctx,
						agent.name,
						current.thinking,
						pickedModel === INHERIT ? undefined : pickedModel,
					)) ?? INHERIT;

				store[agent.name] = { model: pickedModel, thinking: pickedThinking };
				changed = true;
				ctx.ui.notify(
					`${agent.name}: ${pickedModel === INHERIT ? "session model" : pickedModel} \u00b7 thinking ${
						pickedThinking === INHERIT ? "inherited" : pickedThinking
					}`,
					"info",
				);
			}

			if (changed) saveModelStore();
		},
	});
}
