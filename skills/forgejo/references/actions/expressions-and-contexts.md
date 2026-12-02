# Expressions, contexts, and environment variables

## Expressions

Expressions use `${{ ... }}` syntax.

### Literals

| Type | Examples |
|------|----------|
| boolean | `true`, `false` |
| null | `null` |
| number | `42`, `3.14` |
| string | `'hello'` (single quotes) |

### Operators

`( )` grouping · `[ ]` index · `.` property · `!` not · `<` `<=` `>` `>=` comparison ·
`==` `!=` equality (strings: case-insensitive) · `&&` and · `||` or

### Status check functions

| Function | Description |
|----------|-------------|
| `success()` | True if no previous steps/jobs failed or were cancelled |
| `always()` | Always true, even when cancelled |
| `failure()` | True when any previous step/job failed |
| `cancelled()` | True when the workflow was cancelled |

> ⚠️ Use `'!cancelled()'` (quoted) to avoid YAML tag interpretation.

### Utility functions

| Function | Description |
|----------|-------------|
| `contains(search, item)` | True if search contains item (case-insensitive) |
| `startsWith(str, search)` / `endsWith(str, search)` | Prefix/suffix test |
| `format(string, replace...)` | Replaces `{0}`, `{1}`, … |
| `join(array, sep)` | Concatenate array with optional separator |
| `toJSON(value)` | Pretty-print JSON representation |
| `fromJSON(value)` | Parse JSON string to object/data type |
| `hashFiles(pattern...)` | SHA-256 hash of matched files (requires Node.js) |

## Contexts

| Context | Description |
|---------|-------------|
| `secrets` | Secrets available in the repository |
| `vars` | Variables available in the repository |
| `env` | Environment variables defined in the workflow |
| `forgejo` (or `forge`) | Information about the workflow run |
| `matrix` | Current matrix row values |
| `steps` | Information about steps that have already run |
| `needs` | Information about jobs that have already run |
| `inputs` | Input parameters given to an action |
| `runner` | Information about the runner and OS |

The `github` context is defined to be the **same** as `forgejo` for compatibility with
GitHub Actions.

### Context availability

| Workflow key | Accessible contexts | Functions |
|--------------|---------------------|-----------|
| `run-name` | `forgejo`, `inputs`, `vars` | — |
| `concurrency` | `forgejo`, `inputs`, `vars` | — |
| `env` (top-level) | `env`, `forgejo`, `inputs`, `secrets`, `vars` | — |
| `jobs.<id>.if` | `env`, `forgejo`, `inputs`, `needs`, `secrets`, `vars` | `always`, `cancelled`, `failure`, `success` |
| `jobs.<id>.outputs.<out>` | `env`, `forgejo`, `inputs`, `job`, `matrix`, `needs`, `runner`, `secrets`, `steps`, `strategy`, `vars` | — |
| `jobs.<id>.steps[*].if` | `env`, `forgejo`, `inputs`, `job`, `matrix`, `needs`, `runner`, `secrets`, `steps`, `strategy`, `vars` | `always`, `cancelled`, `failure`, `success`, `hashFiles` |
| `jobs.<id>.steps[*].run` | `env`, `forgejo`, `inputs`, `job`, `matrix`, `needs`, `runner`, `secrets`, `steps`, `strategy`, `vars` | `hashFiles` |
| `jobs.<id>.steps[*].with` | `env`, `forgejo`, `inputs`, `job`, `matrix`, `needs`, `runner`, `secrets`, `steps`, `strategy`, `vars` | `hashFiles` |
| `jobs.<id>.strategy` | `forgejo`, `inputs`, `needs`, `vars` | — |
| `on.workflow_call.outputs.<id>.value` | `forgejo`, `inputs`, `jobs`, `vars` | — |

> ⚠️ Within a single workflow key you **cannot** reference context variables defined in
> that same key:
>
> ```yaml
> env:
>   EVENT: '${{ forgejo.event_name }}'
>   IS_PUSH: "${{ env.EVENT == 'push' }}"   # false — env.EVENT is undefined here
> ```

### `secrets`

Map of repository secrets. **Empty** for `pull_request` events from forks.

### `vars`

Map of repository variables.

### The forgejo context

Identical to the matching environment variables. Every `FORGEJO_*` variable also has a
`GITHUB_*` equivalent with the same suffix (`FORGEJO_REPOSITORY` == `GITHUB_REPOSITORY`).
`FORGEJO_*` requires Forgejo Runner v7.0.0+; earlier runners only set `GITHUB_*`.

| Field | Env var | Description |
|-------|---------|-------------|
| `action` | `FORGEJO_ACTION` | Numerical id of the current step |
| `action_path` | `FORGEJO_ACTION_PATH` | Path of action files when running a `composite` action |
| `action_repository` | `FORGEJO_ACTION_REPOSITORY` | Owner/repo of the action (e.g. `actions/checkout`) |
| `actor` | `FORGEJO_ACTOR` | User who triggered the workflow |
| `api_url` | `FORGEJO_API_URL` | API endpoint (e.g. `https://code.forgejo.org/api/v1`) |
| `base_ref` | `FORGEJO_BASE_REF` | PR base branch (PR events only) |
| `event` | — | JSON object with the event payload details |
| `event_name` | `FORGEJO_EVENT_NAME` | Event name (e.g. `push`) |
| `event_path` | `FORGEJO_EVENT_PATH` | Path to the full event webhook payload |
| `head_ref` | `FORGEJO_HEAD_REF` | PR head branch (PR events only) |
| `job` | `FORGEJO_JOB` | `job_id` of the current job |
| `ref` | `FORGEJO_REF` | Full git reference (e.g. `refs/heads/main`) |
| `ref_name` | `FORGEJO_REF_NAME` | Short ref name (e.g. `main`) |
| `ref_type` | — | `branch` or `tag` |
| `repository` | `FORGEJO_REPOSITORY` | Owner/repo (e.g. `forgejo/docs`) |
| `repository_owner` | `FORGEJO_REPOSITORY_OWNER` | Repository owner |
| `run_id` | `FORGEJO_RUN_ID` | Unique run id in the instance |
| `run_number` | `FORGEJO_RUN_NUMBER` | Unique run id in the repository |
| `run_attempt` | `FORGEJO_RUN_ATTEMPT` | Attempt number (1-based, increments on re-run) |
| `server_url` | `FORGEJO_SERVER_URL` | Forgejo instance URL |
| `sha` | `FORGEJO_SHA` | Commit SHA that triggered the workflow |
| `token` | `FORGEJO_TOKEN` | Automatic auth token (see [`security.md`](security.md#automatic-token)) |
| `workspace` | `FORGEJO_WORKSPACE` | Default working directory |
| `workflow_ref` | `FORGEJO_WORKFLOW_REF` | `owner/repo/.forgejo/workflows/<name>.yaml@refs/heads/main` |

To inspect the event payload, dump the context:

```yaml
debug:
  runs-on: docker
  steps:
    - name: event
      run: |
        cat <<'EOF'
        ${{ toJSON(forgejo) }}
        EOF
```

> ⚠️ The automatic token is masked in output, but avoid displaying it on a public
> instance anyway.

### `matrix`

Available when `strategy.matrix` is defined: `${{ matrix.<key> }}`.

### `steps`

Outputs of steps with an `id` that have already run. Outputs are written to
`$FORGEJO_OUTPUT`:

```yaml
- id: mystep
  run: echo 'check=good' >> $FORGEJO_OUTPUT
- run: test ${{ steps.mystep.outputs.check }} = good
```

Multiline outputs:

```yaml
- id: mystep
  run: |
    cat >> $FORGEJO_OUTPUT <<EOF
    thekey<<STRING
    value line 1
    value line 2
    STRING
    EOF
```

### `needs`

Information about jobs that ran before the current job (via `needs`). Access outputs
with `${{ needs.<job_id>.outputs.<name> }}`.

### `inputs`

Inputs passed via `steps[*].with` (for actions) or `jobs.<id>.with` (for reusable
workflows).

### `runner`

| Context | Env var | Description |
|---------|---------|-------------|
| `runner.os` | `RUNNER_OS` | `Linux`, `Windows`, `macOS`, or `undefined` |
| `runner.arch` | `RUNNER_ARCH` | `X86`, `X64`, `ARM`, `ARM64`, or `undefined` |
| `runner.temp` | `RUNNER_TEMP` | Temporary directory provided by the runner |
| `runner.tool_cache` | `RUNNER_TOOL_CACHE` | Tool install dir (default `/opt/hostedtoolcache`) |

> For GitHub compatibility, `runner.os`/`runner.arch` only contain GitHub-defined values;
> unsupported platforms yield `undefined`. The tool cache dir is **not** cached across
> builds (kept for compatibility); mount a volume to `/opt/hostedtoolcache` to enable it
> for actions that support it.

## Environment variables

In addition to the `FORGEJO_*` variables in the table above:

| Variable | Description |
|----------|-------------|
| `CI` | Always `true` |
| `FORGEJO_ACTIONS` | Always `true` when the runner runs the workflow |
| `FORGEJO_ENV` | Path to file that sets vars from workflow commands (per step) |
| `FORGEJO_OUTPUT` | Path to file that sets step outputs (per step) |
| `FORGEJO_PATH` | Path to file that sets `PATH` (per step) |

Use `$FORGEJO_OUTPUT`, `$FORGEJO_ENV`, and `$FORGEJO_PATH` for the workflow-command
files; the `GITHUB_*` spellings remain as aliases.
