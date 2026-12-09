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

## Temporary files

- Never write scratch/temp files outside the current working directory —
  not `$HOME`, not `/tmp`, not absolute paths elsewhere. Use a hidden
  scratch dir inside the cwd (e.g. `.scratch/`) and clean it up when done.
- Leaving the working directory requires strict necessity (the tool or task
  explicitly demands it) or the user's explicit instruction; say so in the
  response if you do.
- Delete scratch files when you're done with them — intermediate notes,
  downloaded fixtures, dumps, and other traces should not pile up. If a
  scratch file might be useful to the user afterwards, ask instead of
  leaving it behind silently.

## Images

- Check an image's dimensions and size (`file`, `identify`) before reading it
  into context. Downscale or crop oversized ones first — a single big
  screenshot can fill the context window.
