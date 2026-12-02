// Auto-discovers the CoreX gateway's model inventory from GET {baseURL}/models.
//
// Opencode has no built-in discovery for custom OpenAI-compatible providers
// (only ollama/lmstudio/vllm), so this plugin runs the `config` hook at startup
// and fills config.provider.corex.models with whatever the gateway advertises,
// mapping the gateway's metadata (context window, capabilities, pricing) onto
// opencode's model schema.
//
// Explicit entries in opencode.json always win over discovered ones.

const PROVIDER_ID = "corex"
const TIMEOUT_MS = 10_000

// opencode resolves {env:VAR} itself, but the plugin may see the raw config.
const resolveEnv = (value) =>
  typeof value === "string"
    ? value.replace(/\{env:([^}]+)\}/g, (_, name) => process.env[name] ?? "")
    : value

const isChatModel = (entry) => {
  const meta = entry?.metadata ?? {}
  if (Array.isArray(meta.modes) && meta.modes.length > 0 && !meta.modes.includes("chat")) return false
  if (Array.isArray(meta.categories) && meta.categories.length > 0) {
    const usable = meta.categories.some((c) => c === "text_generation" || c === "chat")
    if (!usable) return false
  }
  return true
}

const toModel = (entry) => {
  const meta = entry.metadata ?? {}
  const caps = meta.capabilities ?? {}
  const pricing = meta.pricing ?? {}

  const model = { name: meta.display_name || entry.id }

  if (meta.context_window || meta.max_output_tokens) {
    model.limit = {}
    if (meta.context_window) model.limit.context = meta.context_window
    if (meta.max_output_tokens) model.limit.output = meta.max_output_tokens
  }

  if (caps.function_calling !== undefined) model.tool_call = Boolean(caps.function_calling)
  if (caps.reasoning !== undefined) model.reasoning = Boolean(caps.reasoning)
  if (caps.vision !== undefined) model.attachment = Boolean(caps.vision)

  if (pricing.input_per_mtok !== undefined || pricing.output_per_mtok !== undefined) {
    model.cost = {
      input: pricing.input_per_mtok ?? 0,
      output: pricing.output_per_mtok ?? 0,
      cache_read: pricing.cached_input_per_mtok ?? 0,
      cache_write: 0,
    }
  }

  return model
}

export const CorexModels = async () => ({
  config: async (config) => {
    const providers = (config.provider ??= {})
    const corex = providers[PROVIDER_ID]
    if (!corex) return

    const options = (corex.options ??= {})
    const baseURL = resolveEnv(options.baseURL || process.env.GW_BASE_URL)
    if (!baseURL) {
      console.error("[corex-models] GW_BASE_URL is not set; skipping discovery")
      return
    }
    const apiKey =
      resolveEnv(options.apiKey) || process.env.GW_API_KEY
    if (!apiKey) {
      console.error("[corex-models] GW_API_KEY is not set; skipping discovery")
      return
    }

    try {
      const response = await fetch(`${baseURL.replace(/\/+$/, "")}/models`, {
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`)

      const payload = await response.json()
      const discovered = {}
      for (const entry of payload?.data ?? []) {
        if (!entry?.id || !isChatModel(entry)) continue
        discovered[entry.id] = toModel(entry)
      }

      const count = Object.keys(discovered).length
      if (count === 0) return

      // Config entries win over discovered ones.
      corex.models = { ...discovered, ...(corex.models ?? {}) }
      console.error(`[corex-models] discovered ${count} models from ${baseURL}`)
    } catch (error) {
      console.error(
        `[corex-models] discovery failed (${baseURL}): ${error?.message ?? error} — keeping configured models`,
      )
    }
  },
})
