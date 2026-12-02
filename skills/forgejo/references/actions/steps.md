# Steps

A step either runs a shell command (`run`) or calls an action (`uses`).

| Step key | Purpose |
|----------|---------|
| `run` | Shell script |
| `working-directory` | Directory for `run` |
| `shell` | Interpreter for `run` |
| `id` | Unique identifier for output references |
| `if` | Conditional execution |
| `uses` | Action to call |
| `with` | Action inputs (or Docker `args`/`entrypoint`) |
| `env` | Step-scoped environment variables |
| `continue-on-error` | Let the job continue and succeed |
| `timeout-minutes` | Step timeout |

## `run`

Shell script, runs as root with the default shell unless overridden by `shell`.

```yaml
steps:
  - run: |
      grep Alpine /etc/os-release
      echo SUCCESS
```

## `working-directory`

```yaml
steps:
  - run: test $(pwd) = /tmp
    working-directory: /tmp
```

## `shell`

Interpreter for `run`. Defaults to `bash`, falling back to `sh` if bash is absent
(fallback requires Forgejo Runner >= v8.0.0). The literal `{0}` is replaced with the
path to a temp file containing the script.

```yaml
steps:
  - shell: dash -e {0}
    run: echo using dash here
```

Shell aliases:

| Alias | Expansion |
|-------|-----------|
| `bash` | `bash --noprofile --norc -e -o pipefail {0}` |
| `sh` | `sh -e {0}` |
| `node` | `node {0}` |
| `python` | `python {0}` |

## `id`

Unique step identifier, required to reference `steps.<step_id>.outputs`.

## `if`

```yaml
steps:
  - name: on PR open
    if: ${{ forgejo.event_name == 'pull_request' && forgejo.event.action == 'opened' }}
  - name: on PR close
    if: ${{ forgejo.event_name == 'pull_request' && forgejo.event.action == 'closed' }}
```

Step `if` may use `env`, `forgejo`, `inputs`, `job`, `matrix`, `needs`, `runner`,
`secrets`, `steps`, `strategy`, and `vars`; functions `always`, `cancelled`, `failure`,
`success`, and `hashFiles` are available.

## Action call syntax (uses)

```yaml
steps:
  # Relative (prepends DEFAULT_ACTIONS_URL, default https://data.forgejo.org)
  - uses: actions/checkout@v6
  # Fully qualified URL (recommended)
  - uses: https://data.forgejo.org/actions/checkout@v6
  # Remote container action
  - uses: docker://code.forgejo.org/actions/some-action:latest
  # Local action
  - uses: ./.forgejo/actions/my-action
```

> ⚠️ Prefer fully qualified URLs — the admin may change `DEFAULT_ACTIONS_URL`, breaking
> relative refs.

Version pinning (after `@`):

```yaml
- uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd  # commit SHA (recommended)
- uses: actions/checkout@v6.0.2                                      # full tag
- uses: actions/checkout@v6                                          # partial tag (newest match)
- uses: actions/checkout@main                                        # branch
```

> ⚠️ Use commit SHAs for security (tags can be compromised).

> ⚠️ For local `./` actions, remember to `actions/checkout` the repository first.

Action **authoring** (`action.yml`, node/docker/composite) is in
[`custom-actions.md`](custom-actions.md).

## `with` — action inputs

```yaml
steps:
  - uses: ./.forgejo/local-action
    with:
      input-two: 'two'
```

Inputs are defined/documented in the action's `action.yml`.

## `with.args` / `with.entrypoint` — Docker actions

For Dockerfile-based actions:

- `with.args` overrides the `CMD` passed to the container's `ENTRYPOINT`
  (defaults to the Dockerfile's `CMD`).
- `with.entrypoint` overrides the `ENTRYPOINT` (must be the path to the executable).

```yaml
steps:
  - uses: docker://some/action:latest
    with:
      entrypoint: /custom-entrypoint.sh
      args: "--flag value"
```

## `env`

Step-level environment variables (like top-level `env` but scoped to the step).

## `continue-on-error`

```yaml
steps:
  - run: echo "failing step" && false
    continue-on-error: true
  - run: echo "still runs; job succeeds"
```

When a step with `continue-on-error` fails: `steps.<id>.outcome` = `failure`, but
`steps.<id>.conclusion` = `success`.

## `timeout-minutes`

```yaml
steps:
  - run: sleep 301
    timeout-minutes: 5
  - run: echo "this will not get run"
```

## Context availability

`jobs.<id>.steps[*].if`, `.run`, and `.with` can use `env`, `forgejo`, `inputs`, `job`,
`matrix`, `needs`, `runner`, `secrets`, `steps`, `strategy`, and `vars`. The `if` key adds
the status functions; `run` and `with` can use `hashFiles`. See
[`expressions-and-contexts.md`](expressions-and-contexts.md#context-availability).
