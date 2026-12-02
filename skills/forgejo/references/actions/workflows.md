# Workflows, triggers, defaults, and concurrency

Workflow files are YAML placed in `.forgejo/workflows/` at the repository root.

```yaml
name: CI                      # optional display name (defaults to filename)
on: [push]
jobs:
  test:
    runs-on: docker
    steps:
      - uses: actions/checkout@v6
      - run: echo "Running tests"
```

A workflow contains one or more **jobs**, which run on **runners** as a sequence of
**steps**. Steps run shell commands or **actions** (reusable procedures).

| Concept | Description |
|---------|-------------|
| **Workflow** | A configurable automated process defined in YAML |
| **Job** | A unit of work that runs on a single runner |
| **Step** | An individual task within a job (`run` a command or `uses` an action) |
| **Action** | A reusable piece of code (like a function) |
| **Runner** | A machine that executes jobs |
| **Event** | A trigger that starts a workflow (push, pull_request, …) |
| **Expression** | `${{ ... }}` syntax for dynamic values |
| **Context** | Objects with workflow info (`forgejo`, `secrets`, `env`, …) |

## Top-level keys

| Key | Description |
|-----|-------------|
| `name` | Optional workflow display name (shown in Actions tab). Defaults to filename. |
| `run-name` | Optional display name for individual runs. Supports `forgejo`, `inputs`, `vars`. |
| `on` | Required trigger event(s). |
| `defaults` | Defaults for all jobs (overridable per-job, then per-step). |
| `enable-email-notifications` | Send email when a run fails. |
| `enable-openid-connect` | Allow all jobs to generate OIDC ID tokens. |
| `env` | Environment variables available to all jobs. |
| `concurrency` | Control concurrent executions of the workflow. |
| `jobs` | Required — the list of jobs. |

## Defaults

`defaults` sets global defaults for all jobs. Override chain:
**workflow `defaults` → job `defaults` → per-step option**.

```yaml
defaults:
  run:
    shell: bash
    working-directory: ./scripts
```

- `defaults.run.shell` — default `steps[*].shell` for all jobs.
- `defaults.run.working-directory` — default `steps[*].working-directory` for all jobs.

Both can be overridden per job with `jobs.<job_id>.defaults.run.shell` and
`jobs.<job_id>.defaults.run.working-directory`.

## Events (triggers)

### `on` — basic form

```yaml
on:
  <event-name>:
    <event-parameter>: ...
```

### `on.push`

Triggered when a commit or tag is pushed.

```yaml
on:
  push:
    branches:            # only when pushed to these branches
      - 'mai*'
    paths:               # only when the commit modifies these paths
      - '**/test.yml'
    tags:                # only when the pushed tag matches
      - 'v1.*'
```

- If both `branches` and `paths` are present, **both** must match.
- ⚠️ Combining `tags` with `paths` or `branches` is **not intended**.

### `on.issues`

Triggered on issue events. `types` defaults to `[opened, edited]`.

Types: `opened`, `reopened`, `closed`, `labeled`, `unlabeled`, `assigned`,
`unassigned`, `edited`.

```yaml
on:
  issues:
    types: [opened, edited]
```

### `on.issue_comment`

Triggered on comment events for issues and pull requests. `types` defaults to
`[created, edited, deleted]`.

```yaml
on:
  issue_comment:
    types:
      - created
      - edited
      - deleted
```

> ⚠️ **Caution:** This event is only generated if the workflow exists on the
> **default branch** and the associated SHA is the tip of the default branch. It will not
> use a workflow found in a pull request.

### `on.pull_request`

Triggered on pull request events. `types` defaults to `[opened, synchronize, reopened]`.

Types: `opened`, `reopened`, `closed`, `labeled`, `unlabeled`, `synchronize`,
`assigned`, `unassigned`, `edited`.

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened]
```

> ⚠️ If the head of a PR is from a **forked** repository, secrets are **not available**
> and the automatic token has **read-only** permissions.

### `on.pull_request_target`

Like `on.pull_request` but runs in the context of the **target branch**. Differences:

- Secrets from the base repository are available.
- OIDC env vars are available if `enable-openid-connect` is set.
- The automatic token has **write** permission.
- The workflow runs from the **default branch** of the base repo: PR workflow changes are
  ignored, and `actions/checkout` checks out the default branch (not the PR content).

> ⚠️ **Strongly recommended to NOT interact with untrusted PR code.** Known risks:
> leaking `FORGEJO_TOKEN`/`GITHUB_TOKEN`, leaking OIDC request vars, leaked tokens
> persisted by `actions/checkout` (unless `persist-credentials: false`), secret exposure
> via env inspection, and cache poisoning via `actions/cache`. The safest configuration
> is to **not checkout the PR code at all**. See
> [`security.md`](security.md#pull-request-security).

### `on.release`

Triggered on release events. Types: `published`, `edited`, `deleted`.

```yaml
on:
  release:
    types: [published, edited, deleted]
```

### `on.schedule`

Trigger at a scheduled time (POSIX cron). Only schedules in the **default branch** are
used; schedules on other branches/PRs are ignored.

```yaml
on:
  schedule:
    - cron: '30 5,17 * * *'        # UTC by default
      timezone: Europe/Berlin       # optional IANA timezone
```

> ⚠️ Avoid scheduling during DST transition hours: workflows scheduled when the clock
> jumps forward are **skipped**; when the clock moves backward they run **twice**. Forgejo
> handles DST differently than GitHub for historical reasons.

### `on.workflow_call` — reusable workflow

Declares that this workflow can be called by another workflow. Input types are `boolean`,
`number`, and `string`; each may have `description`, `required`, and `default`.

```yaml
on:
  workflow_call:
    inputs:
      environment:
        required: true
        type: string
    outputs:
      output1:
        value: ${{ jobs.callee.outputs.job-output }}
```

Full input/output/secrets schema and the calling side:
[`reusable-workflows.md`](reusable-workflows.md).

### `on.workflow_dispatch` — manual trigger

Triggered via the Forgejo UI or the API
(`POST /repos/{owner}/{repo}/actions/workflows/{workflowname}/dispatches`). Input types:
`choice` (dropdown, needs `options`), `boolean`, `number`, `string`.

```yaml
on:
  workflow_dispatch:
    inputs:
      environment:
        description: 'Target environment'
        required: true
        type: string
```

Full input schema, choice options, and the API dispatch call:
[`reusable-workflows.md`](reusable-workflows.md#manual-dispatch-workflow_dispatch).

## Other top-level settings

### `enable-email-notifications`

```yaml
enable-email-notifications: true   # email when a workflow run fails
```

Sent to the user who triggered the run (PR author, pusher, …), unless they disabled
email notifications. For runs with no associated user (e.g. scheduled), sent to the
repo owner or the owning organization. Has no effect on Actions webhooks.

### `enable-openid-connect`

```yaml
enable-openid-connect: true
```

Adds `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN` to generate
OIDC ID tokens. Disabled for `pull_request` events from forked repositories.
See [`security.md`](security.md#oidc-openid-connect).

### `env`

```yaml
env:
  KEY1: value1
  KEY2: value2
```

Available in the `env` context (`${{ env.KEY1 }}`) and as regular environment variables.

> ⚠️ Within a single workflow key you **cannot** reference context variables defined in
> that same key. `EVENT: '${{ forgejo.event_name }}'` works, but a later
> `IS_PUSH: "${{ env.EVENT == 'push' }}"` in the same `env:` block is `false` — `env.EVENT`
> is undefined there.

## Concurrency

Controls concurrent executions of a workflow across multiple triggering events.

```yaml
concurrency:
  group: deploy-${{ forgejo.ref }}
  cancel-in-progress: true
```

- **No `group` set** (`push`/`pull_request` synchronize): `cancel-in-progress` defaults
  to `true` — new events cancel previous runs of the same workflow/branch.
- **`group` set:** only one workflow per group runs at a time. `cancel-in-progress`:
  - `true` (default for push/PR): cancel previous runs in the group.
  - `false`: queue new runs behind the in-progress one (ordering not strictly
    guaranteed, e.g. UI re-runs).
- Groups are case-insensitive and may reference `forgejo`/`forge`/`github`, `inputs`,
  `vars`.
- `cancel-in-progress` accepts expressions — e.g. sequential only for non-main:

```yaml
concurrency:
  cancel-in-progress: ${{ forgejo.ref_name != 'main' }}
```

> Multiple jobs **within** a workflow are not affected by `concurrency`; use `needs` for
> intra-workflow ordering. Concurrency is best-effort, not an absolute guarantee.

## Where to go next

- Job keys and matrices: [`jobs.md`](jobs.md)
- Containers and sidecar services: [`containers-and-services.md`](containers-and-services.md)
- Step syntax: [`steps.md`](steps.md)
- Expressions and contexts: [`expressions-and-contexts.md`](expressions-and-contexts.md)
- Complete pipelines: [`templates.md`](templates.md)
