# Subagent extension

Forked from pi's reference implementation
(`examples/extensions/subagent/` in the pi-coding-agent package) and adapted for
three agents with interactively chosen models.

## Agents

Agent definitions live in `~/.pi/agent/agents/` (user scope, always loaded):

| Agent | Use it for |
|---|---|
| `smart` | Specs (`spec`), architecture/design (`architect`), plans, hard diagnosis |
| `fast` | Executing a plan/spec stage (`work`), mechanical refactors, repetitive edits, tests, straightforward lookups |
| `reviewer` | Reviewing completed work against its spec/plan and reporting findings |

Neither agent pins a model in frontmatter, on purpose: model and thinking
level are chosen at runtime so they can be changed without editing files.

Project-local agents (`<repo>/.pi/agents/*.md`) are opt-in with
`agentScope: "both"` and ask for confirmation in untrusted projects.

## Choosing models and thinking effort

Both are chosen at runtime, never in the agent files. For each agent the
resolution order is:

1. `model` argument on the tool call — only when the user asked for a specific model.
2. `model:` in the agent's frontmatter — not used here.
3. The choice stored in `~/.pi/agent/subagent-models.json`.
4. An interactive picker (first use of that agent in an interactive session);
   the answers are stored.
5. Nothing available (print/CI runs): inherit the dispatching session's model
   and thinking level.

```json
{
  "smart": { "model": "corex/glm-5.3", "thinking": "high" },
  "fast": { "model": "inherit", "thinking": "off" }
}
```

`"inherit"` is valid for either field: that agent follows whichever model /
thinking level the main session uses, so switching the session switches the
subagent too. An unknown or stale model is ignored and re-asked.

The legacy shape (a bare model string per agent) is still read; it becomes a
model-only choice and the thinking level is asked for on first use.

### The pickers

`/subagent-models` (or the first dispatch of an agent) opens two searchable
lists per agent:

1. **Model** — *every* model with working credentials, so `enabledModels` only
   affects ordering (`scoped` badge) and never hides anything. Type to
   fuzzy-filter, `↑↓` to move, `enter` to select, `esc` to cancel.
2. **Thinking effort** — `inherit`, `off`, `minimal`, `low`, `medium`, `high`,
   `xhigh`, `max`, limited to the levels the chosen model actually supports
   (a non-reasoning model only offers `off`). `esc` keeps `inherit`.

```
/subagent-models          # configure both agents
/subagent-models smart    # configure one
```

Cancelling the model list leaves that agent unchanged (a first-use pick is also
not stored). The usage line under a subagent shows the model with its thinking
effort, e.g. `deepseek • high`.

## The usage line

Each result ends with one dim line laid out like the main status bar, two spaces
between items:

```
⏳ 42s  💬 80k/200k  🪙 $0.066  59 turns  ↑83k ↓20k  R2.8M  deepseek • high
```

- `⏳` elapsed wall clock: `42s`, then `04m07s` once it passes a minute. It ticks
  once a second while the subagent runs — a child only reports complete messages
  and tool results, so the extension wakes the display itself during long model
  calls.
- `💬` context used against the child model's window, when that model can be
  resolved from the reported `provider`/`model`. Yellow above 70%, red above 90%.
- `🪙` cost in dollars (3 decimals, so sub-cent runs stay visible).
- `59 turns`, `↑`/`↓` tokens, `R`/`W` cache read/write.
- `model • thinking` last, matching the footer.

Chain steps and parallel tasks each get their own line; their `Total:` line
shows the batch wall clock, not the sum of the steps. Informational only —
nothing is stored or acted on.

## Usage

```
Use the smart subagent to write a spec for <feature>.
Then run its first stage with the fast subagent.
```

- single: `{ agent, task }`
- parallel: `{ tasks: [{ agent, task }] }` — max 8 tasks, 4 concurrent
- chain: `{ chain: [{ agent, task }, …] }` — `{previous}` is replaced by the
  prior step's output; stops at the first failure

## Notes

- Each subagent is a separate `pi --mode json -p --no-session` process, so its
  context is isolated; only its final assistant message returns to the parent.
- Children get the resolved `--model` and `--thinking`, and are started with
  `--exclude-tools subagent`, so a subagent cannot delegate further.
- Tool calls, usage, cost, elapsed time and the model used per agent show in the
  tool call (Ctrl+O for the full task, tool calls and markdown output).
- Single and chain outputs are capped at pi's default 50 KB / 2 000-line budget
  (parallel keeps a 50 KB budget per task); the full text stays in the tool
  details.
- Ctrl+C aborts the dispatch: the child gets SIGTERM, escalating to SIGKILL
  after five seconds, and the partial output, usage and elapsed time are kept
  and reported as an error result.
- A child that exits non-zero, dies from a signal or fails to spawn produces an
  error result with labelled diagnostics (error, signal, stderr, last output).
- A finished child's spend is recorded in the session, so the footer's cost and
  the per-model breakdown in `/session` count subagent usage.
- Changes to these files take effect on `/reload` or a new session.
