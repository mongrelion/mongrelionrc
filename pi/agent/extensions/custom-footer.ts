/**
 * Custom Footer Extension — v6 (Stages 1-7 + Upgrade A)
 * Replaces pi's default footer with a custom layout:
 *   📂 <cwd>  🌳 <branch>  💬 <used>/<window>  🪙 <$cost>  ⏳ 2.1s (30t/s)    qwen/qwen3.6-35b-a3b • high
 *
 * Upgrade A: ⏳ shows total turn response time + wall-clock TPS.
 * Wall-clock TPS = new output tokens / full turn duration, capped at ~500 t/s.
 * Lower TPS relative to model baseline indicates context bloat is hurting performance.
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

/** Sum output tokens from all assistant messages in entries. */
function sumAssistantOutputTokens(entries: SessionEntry[]): number {
  let total = 0;
  for (const entry of entries) {
    if (
      entry.type === "message" &&
      entry.message.role === "assistant"
    ) {
      total += (entry.message as AssistantMessage).usage.output;
    }
  }
  return total;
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

/** Sum input tokens and output tokens across all assistant message entries. */
function sumInputOutputTokens(entries: SessionEntry[]): { input: number; output: number } {
  let input = 0;
  let output = 0;
  for (const entry of entries) {
    if (entry.type === "message" && entry.message.role === "assistant") {
      const msg = entry.message as AssistantMessage;
      // Only LLM-generated messages carry per-million-rate cost data.
      input += msg.usage.cost.input ?? 0;
      output += msg.usage.cost.output ?? 0;
    }
  }
  return { input, output };
}

/** Compute total cost given summed per-million token counts and model rates. */
function computeCost({ inputTokens, outputTokens }: { inputTokens: number; outputTokens: number },
                     rates: { input: number; output: number }): number {
  return (inputTokens / 1_000_000) * rates.input + (outputTokens / 1_000_000) * rates.output;
}

// ─── Upgrade A: Turn-level timing ──────────────────────────────────

/** Timestamp of the current agent turn start (milliseconds). */
let requestStartMs: number | null = null;

/** Captured at session_start, used to snapshot tokens at agent_start. */
let cachedSessionManager: any = null;

/** Output tokens already in session before this turn started. */
let preTurnOutputTokens: number = 0;

/** Output tokens generated during the last turn. */
let lastTurnOutputTokens: number | null = null;

/** Duration of the last turn in seconds, or null. */
let lastResponseTimeSec: number | null = null;

/** Tokens per second for the last turn (wall-clock), or null. */
let lastTurnTPS: number | null = null;

// ─── Extension ──────────────────────────────────────────────────────

export default function (pi: ExtensionAPI) {
  let enabled = false;

  // Track turn response time + TPS for Upgrade A

  // agent_start fires once per prompt — marks the full turn boundary.
  // Snapshot current total output tokens so we can compute delta at agent_end.
  pi.on("agent_start", () => {
    requestStartMs = Date.now();
    if (cachedSessionManager) {
      preTurnOutputTokens = sumAssistantOutputTokens(cachedSessionManager.getEntries());
    }
  });

  // agent_end fires after the entire turn is done.
  pi.on("agent_end", async (_event, ctx) => {
    if (requestStartMs == null) return;

    const durationSec = (Date.now() - requestStartMs) / 1000;
    requestStartMs = null;

    // Delta output tokens = total now minus what was already there at agent_start.
    // This correctly handles multi-step tool-use turns (each sub-turn is one
    // agent_start/agent_end cycle).
    const currentOutputTokens = sumAssistantOutputTokens(ctx.sessionManager.getEntries());
    const turnOutputTokens = Math.max(0, currentOutputTokens - preTurnOutputTokens);

    lastResponseTimeSec = durationSec;
    lastTurnOutputTokens = turnOutputTokens;

    // Wall-clock TPS: new output tokens / total turn time.
    // Lower TPS relative to the model's baseline indicates context bloat is hurting performance.
    if (turnOutputTokens > 0 && durationSec > 0.2) {
      const rawTPS = turnOutputTokens / durationSec;
      // Sanity cap: no real model exceeds ~500 t/s generation speed.
      // Values above this indicate measurement noise (cache hits etc).
      lastTurnTPS = Math.min(rawTPS, 500);
    } else {
      // Near-instant response or no tokens — TPS meaningless; show nothing
      lastTurnTPS = null;
    }
  });

  // ── Session lifecycle ────────────────────────────────────────────

  pi.on("session_start", async (_event, ctx) => {
    // Cache session manager reference for use in agent_start / agent_end
    cachedSessionManager = ctx.sessionManager;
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

          // 5. Turn response time + TPS (⏳) — Upgrade A
          let timeItem: string;
          if (lastResponseTimeSec != null) {
            const tpsStr = lastTurnTPS != null ? ` (${lastTurnTPS.toFixed(0)}t/s)` : "";
            timeItem = `⏳ ${formatDuration(lastResponseTimeSec)}${tpsStr}`;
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
