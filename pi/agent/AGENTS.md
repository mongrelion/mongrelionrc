# Workflow

## Orchestration

The main session is the orchestrator: it plans, delegates, and keeps its own
context small. For non-trivial work:

- `smart` writes the spec/plan; `fast` implements; `reviewer` reviews.
- The coordinator triages the reviewer's findings and decides — accepted
  findings go back to `fast`. Re-review when fixes were non-trivial.
- Delegate bulk reading to `fast`; bring back summaries, not file contents.
- Trivial work (a one-line edit, a single question) stays in-session.

## Run time

- The bash tool has no default timeout: give any command that might not return
  — servers, `logs -f`, watchers, prompts, network waits — an explicit `timeout`.
- A hung command or subagent is killed by the user. Treat the result as hung:
  say so, re-dispatch smaller or differently, never retry the identical call.

## Images

- Check an image's dimensions and size (`file`, `identify`) before reading it
  into context. Downscale or crop oversized ones first — a single big
  screenshot can fill the context window.
