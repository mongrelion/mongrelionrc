/**
 * Custom Footer Extension — v7 (streaming TPS)
 * Replaces pi's default footer with a custom layout:
 *   📂 <cwd>  🌳 <branch>  💬 <used>/<window>  🪙 <$cost>  ⏳ 2.1s (30t/s)    qwen/qwen3.6-35b-a3b • high
 *
 * ⏳ shows the current (or last) prompt's wall-clock duration plus the model's
 * raw generation speed: output tokens divided by streaming time only — per
 * assistant message, from message_start to message_end, summed across the run.
 * Tool execution, retry backoff, and queue waits are excluded, so TPS reflects
 * model performance rather than how long tools happened to take. Lower TPS
 * relative to the model baseline indicates context bloat hurting performance.
 *
 * While a message is still streaming, the in-flight token count is estimated
 * from streamed delta text (chars / 3.5) because OpenAI-compatible providers
 * report usage only in the final SSE chunk; at message_end the provider's
 * authoritative usage.output replaces the estimate, so settled values are exact.
 *
 * Run boundaries: agent_start/agent_end fire per low-level run, and one prompt
 * may spawn several runs (auto-retry, compaction retry, queued follow-ups,
 * continuations). We therefore start the prompt clock on the first agent_start
 * and accumulate until agent_settled, which is the final boundary (it also
 * fires on abort). Per-message token/stream accumulation is immune to
 * mid-run compaction dropping session entries.
 */

import type { AssistantMessage } from "@mariozechner/pi-ai";
import type { SessionEntry } from "@mariozechner/pi-coding-agent";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@mariozechner/pi-tui";

// ─── Formatting helpers ──────────────────────────────────────────────

/** Format seconds into human-readable duration.
 *  < 60s → "2.1s"
 *  ≥ 60s → "09m52s" (zero-padded minutes and seconds) */
function formatDuration(sec: number): string {
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${String(m).padStart(2, "0")}m${String(s).padStart(2, "0")}s`;
}

/** Format token counts: same scaling as pi's default footer */
function formatTokens(count: number): string {
  if (count < 1000) return `${count}`;
  if (count < 10_000) return `${(count / 1000).toFixed(1)}k`;
  if (count < 1_000_000) return `${Math.round(count / 1000)}k`;
  if (count < 10_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  return `${Math.round(count / 1_000_000)}M`;
}

/** Replace $HOME prefix with ~ (same as default footer) */
function tildePath(cwd: string): string {
  const home = process.env.HOME || process.env.USERPROFILE;
  if (home && cwd.startsWith(home)) {
    return `~${cwd.slice(home.length)}`;
  }
  return cwd;
}

// ─── Data extractors ────────────────────────────────────────────────

/** Sum input and output token counts across all assistant message entries.
 *  Note: usage.input/usage.output are token counts; usage.cost.* are dollars. */
function sumInputOutputTokens(entries: SessionEntry[]): { input: number; output: number } {
  let input = 0;
  let output = 0;
  for (const entry of entries) {
    if (
      entry.type === "message" &&
      entry.message.role === "assistant"
    ) {
      const msg = entry.message as AssistantMessage;
      input += msg.usage.input ?? 0;
      output += msg.usage.output ?? 0;
    }
  }
  return { input, output };
}
/** Sum session cost from all assistant message entries. */
function sumCost(entries: SessionEntry[]): number {
  let total = 0;
  for (const entry of entries) {
    if (entry.type === "message" && entry.message.role === "assistant") {
      total += (entry.message as AssistantMessage).usage.cost.total;
    }
  }
  return total;
}

/** Compute total cost given summed per-million token counts and model rates. */
function computeCost({ inputTokens, outputTokens }: { inputTokens: number; outputTokens: number },
                     rates: { input: number; output: number }): number {
  return (inputTokens / 1_000_000) * rates.input + (outputTokens / 1_000_000) * rates.output;
}

// ─── Turn timing: wall-clock duration + streaming-only TPS ─────────

/** True while a low-level agent run is in progress. */
let runActive = false;

/** When the current prompt's first run started (ms). Not reset by subsequent
 *  agent_start calls, so retries/continuations accumulate into one prompt. */
let runStartMs: number | null = null;

/** Start time of the currently-open assistant message stream (ms), if any. */
let openMsgStartMs: number | null = null;

/** Streamed characters in the currently-open message, used to estimate its
 *  token count live. Providers (e.g. OpenAI-compatible gateways) typically
 *  report usage only in the final SSE chunk, so usage.output is 0 for most
 *  of the stream; dividing frozen/zero token counts by growing streaming
 *  time produced a fake "countdown". We estimate from delta text instead
 *  and replace with the authoritative usage at message_end. */
let openMsgChars = 0;

/** pi-ai's chars-per-token constant (utils/estimate.ts), for live estimates. */
const CHARS_PER_TOKEN = 3.5;

/** Output tokens generated by streamed assistant messages this prompt. */
let runStreamTokens = 0;

/** Streaming time (ms) accumulated across this prompt's assistant messages. */
let runStreamMs = 0;

/** Settled stats from the last completed prompt. */
let lastResponseTimeSec: number | null = null;
let lastTurnTPS: number | null = null;

/** Minimum accumulated streaming time (ms) before TPS is considered meaningful. */
const MIN_STREAM_MS = 500;

/** Current prompt's live stats, or the last settled prompt's stats. */
function getTurnStats(): { sec: number; tps: number | null } | null {
  if (runActive && runStartMs != null) {
    const now = Date.now();
    const sec = (now - runStartMs) / 1000;
    // Include the in-flight message's streaming time so far.
    const streamMs = runStreamMs + (openMsgStartMs != null ? now - openMsgStartMs : 0);
    const tokens = runStreamTokens + Math.ceil(openMsgChars / CHARS_PER_TOKEN);
    const tps =
      tokens > 0 && streamMs >= MIN_STREAM_MS
        ? tokens / (streamMs / 1000)
        : null;
    return { sec, tps };
  }
  if (lastResponseTimeSec != null) {
    return { sec: lastResponseTimeSec, tps: lastTurnTPS };
  }
  return null;
}

// ─── Extension ──────────────────────────────────────────────────────

export default function (pi: ExtensionAPI) {
  let enabled = false;

  // ── Turn timing ───────────────────────────────────────────────────
  // One prompt = one or more low-level runs; accumulate across them and
  // finalize on agent_settled (the only true end-of-prompt boundary).

  pi.on("agent_start", () => {
    if (!runActive) {
      runActive = true;
      runStartMs = Date.now();
      openMsgStartMs = null;
      openMsgChars = 0;
      runStreamTokens = 0;
      runStreamMs = 0;
    }
  });

  // Per-assistant-message streaming window: message_start → message_end
  // covers model generation (including time-to-first-token) but excludes
  // tool execution between turns.
  pi.on("message_start", (event) => {
    if (!runActive) return;
    if (event.message.role === "assistant") {
      openMsgStartMs = Date.now();
      openMsgChars = 0;
    }
  });

  // Accumulate streamed delta text so live TPS tracks real generation.
  // The provider's usage.output stays 0 until the final SSE chunk on
  // OpenAI-compatible streams, so it cannot be used while streaming.
  pi.on("message_update", (event) => {
    if (!runActive || openMsgStartMs == null) return;
    if (event.message.role !== "assistant") return;
    const ev = event.assistantMessageEvent;
    if (
      ev?.type === "text_delta" ||
      ev?.type === "thinking_delta" ||
      ev?.type === "toolcall_delta"
    ) {
      openMsgChars += ev.delta.length;
    }
  });

  pi.on("message_end", (event) => {
    if (!runActive || openMsgStartMs == null) return;
    if (event.message.role === "assistant") {
      runStreamMs += Date.now() - openMsgStartMs;
      runStreamTokens += (event.message as AssistantMessage).usage?.output ?? 0;
    }
    openMsgStartMs = null;
    openMsgChars = 0;
  });

  pi.on("agent_settled", () => {
    // Final boundary for the whole prompt; also fires on abort.
    if (runStartMs == null) return;
    if (runActive) {
      const now = Date.now();
      const streamMs = runStreamMs + (openMsgStartMs != null ? now - openMsgStartMs : 0);
      const tokens = runStreamTokens + Math.ceil(openMsgChars / CHARS_PER_TOKEN);
      lastResponseTimeSec = (now - runStartMs) / 1000;
      lastTurnTPS =
        tokens > 0 && streamMs >= MIN_STREAM_MS
          ? tokens / (streamMs / 1000)
          : null;
    }
    runActive = false;
    runStartMs = null;
    openMsgStartMs = null;
    openMsgChars = 0;
  });

  // ── Session lifecycle ────────────────────────────────────────────

  pi.on("session_start", async (_event, ctx) => {
    // Reset turn stats so a new/resumed session never shows stale numbers
    // from the previous session.
    runActive = false;
    runStartMs = null;
    openMsgStartMs = null;
    openMsgChars = 0;
    runStreamTokens = 0;
    runStreamMs = 0;
    lastResponseTimeSec = null;
    lastTurnTPS = null;
    enabled = true;
    ctx.ui.setFooter((tui, theme, footerData) => {
      const unsub = footerData.onBranchChange(() => tui.requestRender());

      return {
        dispose: unsub,
        invalidate() {},
        render(width: number): string[] {
          if (!enabled) return [];

          // ── Gather left-side items ────────────────────────────

          const entries = ctx.sessionManager.getEntries();

          // 1. Working directory (📂) — far-left
          let cwdItem: string | null = null;
          {
            const rawCwd = ctx.sessionManager.getCwd();
            cwdItem = `📂 ${tildePath(rawCwd)}`;
          }

          // 2. Git branch (🌳) — skip if not in a repo
          let branchItem: string | null = null;
          {
            const branch = footerData.getGitBranch();
            if (branch) {
              branchItem = `🌳 ${branch}`;
            }
          }

          // 3. Context usage (💬)
          const rawUsage = ctx.getContextUsage?.();
          const tokens = rawUsage?.tokens ?? null;
          const modelWindow = rawUsage?.contextWindow ?? 0;
          let contextLabel: string;
          if (tokens === null) {
            // After compaction — tokens unknown until next LLM response
            contextLabel = `?/${formatTokens(modelWindow)}`;
          } else {
            contextLabel = `${formatTokens(tokens)}/${formatTokens(modelWindow)}`;
          }
          const contextPercent = rawUsage?.percent ?? 0;
          let contextColorKey: "dim" | "warning" | "error" = "dim";
          if (contextPercent > 90) contextColorKey = "error";
          else if (contextPercent > 70) contextColorKey = "warning";
          const contextItem = `💬 ${contextLabel}`;

          // 4. Cost (🪙)
          const { inputTokens, outputTokens } = sumInputOutputTokens(entries);
          const totalCost = sumCost(entries);
          // Use current model's per-million rates for the breakdown display
          const modelRates = ctx.model?.cost ?? { input: 0, output: 0 };
          const computedCost = computeCost({ inputTokens, outputTokens }, modelRates);
          let costItem: string;
          if (inputTokens > 0 || outputTokens > 0) {
            costItem = `🪙 $${computedCost.toFixed(2)} ($${modelRates.input.toFixed(1)} / $${modelRates.output.toFixed(1)})`;
          } else {
            costItem = `🪙 $${totalCost.toFixed(2)} ($${modelRates.input.toFixed(1)} / $${modelRates.output.toFixed(1)})`;
          }

          // 5. Turn response time + model generation speed (⏳)
          let timeItem: string;
          const turnStats = getTurnStats();
          if (turnStats) {
            const tpsStr = turnStats.tps != null ? ` (${turnStats.tps.toFixed(0)}t/s)` : "";
            timeItem = `⏳ ${formatDuration(turnStats.sec)}${tpsStr}`;
          } else {
            timeItem = `⏳ --`;
          }

          // ── Assemble left group in order ──────────────────────

          const leftItems: string[] = [];
          if (cwdItem !== null) leftItems.push(cwdItem);
          if (branchItem !== null) leftItems.push(branchItem);
          leftItems.push(contextItem);
          leftItems.push(costItem);
          leftItems.push(timeItem);

          // ── Apply dim to all items, with color override for context usage ──
          const leftGroupParts: string[] = [];
          for (let i = 0; i < leftItems.length; i++) {
            if (i === leftItems.indexOf(contextItem)) {
              // Per-item color for context usage
              if (contextColorKey === "error") {
                leftGroupParts.push(theme.fg("error", leftItems[i]));
              } else if (contextColorKey === "warning") {
                leftGroupParts.push(theme.fg("warning", leftItems[i]));
              } else {
                leftGroupParts.push(theme.fg("dim", leftItems[i]));
              }
            } else {
              // Default: dim
              leftGroupParts.push(theme.fg("dim", leftItems[i]));
            }
          }
          const leftGroup = leftGroupParts.join("  ");

          // ── Right side (provider • model • thinking level) ────

          let rightSide: string;
          if (ctx.model) {
            let base = ctx.model.id;
            // Add thinking level if model supports reasoning
            const thinkingLevel = pi.getThinkingLevel?.() ?? "off";
            if (ctx.model.reasoning || thinkingLevel !== "off") {
              base = `${base} • ${thinkingLevel}`;
            }

            // Prepend provider if multiple providers available and room
            if (footerData.getAvailableProviderCount() > 1) {
              const candidate = `(${ctx.model.provider}) ${base}`;
              if (visibleWidth(leftGroup) + visibleWidth(candidate) + 2 <= width) {
                rightSide = candidate;
              } else {
                rightSide = base;
              }
            } else {
              rightSide = base;
            }
          } else {
            rightSide = "no-model";
          }

          // ── Layout: left-group | padding | right-side ─────────

          const leftWidth = visibleWidth(leftGroup);
          const rightWidth = visibleWidth(rightSide);
          const minPadding = 2;
          const totalNeeded = leftWidth + minPadding + rightWidth;

          let statsLine: string;
          if (totalNeeded <= width) {
            // Both fit — pad to right-align model info
            const padding = " ".repeat(width - leftWidth - rightWidth);
            statsLine = leftGroup + padding + rightSide;
          } else {
            // Left group too wide — truncate with ellipsis
            availableForRight: {
              const availableForRight = width - leftWidth - minPadding;
              if (availableForRight > 0) {
                const truncatedRight = truncateToWidth(rightSide, availableForRight, "");
                const rightW = visibleWidth(truncatedRight);
                const padding = " ".repeat(Math.max(0, width - leftWidth - rightW));
                statsLine = leftGroup + padding + truncatedRight;
                break availableForRight;
              }
              // Not enough space even for minimum — truncate left group
              statsLine = truncateToWidth(leftGroup, width, "…");
            }
          }

          // ── Return the styled line ────────────────────────────
          // leftGroup items are already individually colored (dim/warning/error)
          // Apply dim only to the trailing padding + right-side.
          const remainder = statsLine.slice(leftGroup.length);
          const dimRemainder = theme.fg("dim", remainder);

          return [leftGroup + dimRemainder];
        },
      };
    });
  });

  // Restore default footer on shutdown / session switch
  pi.on("session_shutdown", async () => {
    enabled = false;
  });
}
