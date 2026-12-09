---
name: forgejo
description: >
  Forgejo for self-hosted Git, in two tracks. Operations track: drive the
  `fjx` CLI for pull requests, issues, and Actions runs/logs — create a PR,
  wait for checks, merge the exact tested commit, comment, debug a red
  pipeline. Authoring track: write and debug Forgejo Actions workflows in
  .forgejo/workflows (triggers, jobs, matrices, containers, expressions,
  reusable workflows, artifacts, secrets). Use whenever a task touches a
  Forgejo repository's PRs, issues, CI, or workflow YAML. Instance base URL
  from `$FORGEJO_URL`; `fjx` authenticates with `$FORGEJO_API_TOKEN`.
allowed-tools: Bash, Read, Write, Edit
metadata:
  color: orange
  emoji: ⚙️
  vibe: ship it, but only when it's green.
---

# Forgejo

Two surfaces, two different jobs:

| Track | Use for | How |
|-------|---------|-----|
| **Operations** | PRs, issues, CI runs, logs | the `fjx` CLI |
| **Authoring** | Workflow YAML in `.forgejo/workflows/` | read `references/actions/` |

## Operating Forgejo: use `fjx`

**Do not hand-roll `curl` for PR or issue operations.** `fjx` already encodes
the token header, the base64 and pagination rules, the label-ID trap, the
`Do` capitalisation, and — most importantly — the merge guard. It is installed
and on `PATH`; run `fjx --help` or `fjx <command> --help` for exact flags.
Never duplicate its interface from memory: ask it.

### The PR transaction

This is the flow to follow when asked to open a PR, watch CI, and merge.

```bash
fjx pr create --title "…" --body-file - --base main   # prints "#42  <url>"
fjx pr checks 42 --wait                              # exit 0 = green, 3 = not
fjx pr merge 42 --when-green --method squash --delete-branch
```

- `pr create` is **idempotent**: an existing open PR for the same head/base is
  reused, not duplicated. Always pass `--body-file -` with a heredoc for
  multi-line bodies.
- `pr checks --wait` reads the base branch's branch protection to learn the
  required contexts, so it waits for CI to *register* instead of mistaking an
  empty status list for success. It also aborts if the branch moves mid-wait.
- `pr merge --when-green` merges the **exact commit the gate evaluated**
  (`head_commit_id`), so a push between check and merge fails with exit 4
  instead of merging untested code.

### Exit codes — branch on these, not on prose

| Code | Meaning | What to do |
|------|---------|------------|
| 0 | success | continue |
| 2 | usage error | fix the invocation; do not retry |
| 3 | checks not green | read the logs, fix the cause |
| 4 | conflict: not mergeable, head moved, PR closed | re-run `pr checks --wait`, then merge again |
| 5 | forbidden (401/403/405/423) | a human or a different token must act |
| 6 | timed out waiting for checks | report the slow context; do not merge |
| 7 | transport or server error | retry once, then report |
| 8 | not found | check the number and the `--repo` |

Never merge on a non-zero exit. Never pass `--force`-style overrides; there are
none, deliberately.

### When CI is red

```bash
fjx pr checks 42                 # which context failed, and its target URL
fjx run list --limit 5           # find the run (numbers are index_in_repo)
fjx run view 12132               # jobs and their statuses
fjx run logs 12132 --job 15538 --tail 100
```

`run logs` caps output at 200 KB by default and cuts on a line boundary — keep
`--tail`/`--job` tight so a log dump does not swamp the context. After fixing,
push and re-run `fjx pr checks 42 --wait`; do not re-merge blindly.

### Everything else

- Issues: `fjx issue create|list|view|comment|close|reopen`. Numbering is
  shared with PRs; `issue list` filters PRs out by default (`--type pulls|all`
  to change that), and `issue view` says so if the number is actually a PR.
- Comments: `fjx pr comment 42 --body-file -` or `fjx issue comment 7 --body …`.
- Anything not covered: `fjx api <METHOD> <path> [-d '<json>']` is a raw
  passthrough that handles auth and maps status codes to the exit codes above.

```bash
fjx api GET /repos/{owner}/{repo}/releases
fjx api POST /repos/{owner}/{repo}/issues/7/comments -d '{"body":"…"}'
```

Only if `fjx api` cannot express it should you read `references/api/`.

## Authoring Actions workflows

Workflows live in `.forgejo/workflows/` — never `.github/workflows/`. Local
actions live in `.forgejo/actions/`.

| Task | Read |
|------|------|
| File structure, triggers, defaults, env, concurrency | `references/actions/workflows.md` |
| Job graph: `needs`, `if`, outputs, timeout, matrix, `runs-on` | `references/actions/jobs.md` |
| Containers, sidecar services, volumes, registry credentials | `references/actions/containers-and-services.md` |
| Step syntax: `run`, `shell`, `working-directory`, `continue-on-error` | `references/actions/steps.md` |
| Expressions, functions, contexts, `forgejo.*`, `FORGEJO_*` | `references/actions/expressions-and-contexts.md` |
| Reusable workflows, `workflow_call`, `workflow_dispatch` | `references/actions/reusable-workflows.md` |
| Author a node/docker/composite action; pin versions | `references/actions/custom-actions.md` |
| Artifacts, cache, packages, pre-commit validation | `references/actions/artifacts-cache-packages.md` |
| Fork-PR permissions, secrets, OIDC, automatic token | `references/actions/security.md` |
| A run fails; schema error; porting from GitHub Actions | `references/actions/troubleshooting.md` |
| Start from a working pipeline | `references/actions/templates.md` |

Rules that still bite:

1. Pin actions by commit SHA with a fully qualified URL:
   `https://data.forgejo.org/actions/checkout@<sha>`.
2. `pull_request` from a fork gets **no secrets** and a read-only
   `FORGEJO_TOKEN`. Never check out and run untrusted PR code under
   `pull_request_target`.
3. The automatic `FORGEJO_TOKEN` cannot push packages; use a PAT with
   `write:package`.
4. Skipped checks report `skipped`, not `success` — which is why the merge gate
   treats `success` and `skipped` as green and nothing else.

## Reference environment

| Thing | Value |
|-------|-------|
| Base URL | `$FORGEJO_URL` (required; no trailing slash, no `/api/v1`) |
| Token | `$FORGEJO_API_TOKEN`, sent as `Authorization: token <PAT>` |
| API base | `$FORGEJO_URL/api/v1` |
| Swagger | `$FORGEJO_URL/api/swagger`, raw spec at `/swagger.v1.json` |
| Workflow dir | `.forgejo/workflows/` |
| Docs | `https://forgejo.org/docs/latest/` |

`$FORGEJO_URL` hosts **your** repositories. `data.forgejo.org` and
`code.forgejo.org` only host the official actions referenced from `uses:` —
never send API calls there.

## Ground truth

When `fjx` and a reference file disagree with the server, the server wins:

```bash
fjx api GET /version
curl -s "$FORGEJO_URL/swagger.v1.json" -o /tmp/swagger.json   # 331 paths
python3 -c "import json;d=json.load(open('/tmp/swagger.json'));\
print(json.dumps(d['paths']['/repos/{owner}/{repo}/issues']['get'],indent=2))"
```

If the server changes shape, `internal/fj/types.go` in the `fjx` repo is what
needs updating — and its wire types are worth re-diffing against the spec after
a Forgejo upgrade.

## File map

```
forgejo/
├── SKILL.md
└── references/
    ├── actions/     # authoring and debugging workflows (read as needed)
    └── api/         # long-tail endpoint tables; only for `fjx api` work
```
