# Reusable workflows and manual dispatch

## `on.workflow_call` — defining a reusable workflow

```yaml
on:
  workflow_call:
    inputs:
      boolean:
        description: 'Boolean'
        required: false
        type: boolean
      number:
        description: 'Number'
        default: '100'
        type: number
      string:
        description: 'String'
        required: true
        type: string
    outputs:
      output1:
        value: ${{ jobs.callee.outputs.job-output }}

jobs:
  callee:
    runs-on: docker
    outputs:
      job-output: ${{ steps.stepwithoutput.outputs.myvalue }}
    steps:
      - id: stepwithoutput
        run: echo "myvalue=outputvalue1" >> $FORGEJO_OUTPUT
```

Input types: `boolean`, `number`, `string`. Each may have `description`, `required`,
`default`.

For `on.workflow_call.outputs.<id>.value`, the available contexts are `forgejo`,
`inputs`, `jobs`, and `vars` (no functions).

## Calling a reusable workflow

At **job level**, use `uses` instead of `runs-on` + `steps`.

Three supported formats:

```yaml
uses: ./.forgejo/workflows/reusable.yml                                        # same repo
uses: some-org/some-repo/.forgejo/workflows/reusable.yml@main                  # other repo (must be public)
uses: https://example.com/some-org/some-repo/.forgejo/workflows/reusable.yml@main  # other instance (must be public)
```

### Workflow expansion

Omit `runs-on` when using `uses` to let Forgejo expand the target workflow's jobs so they
appear as separate jobs in the UI with their own `runs-on`.

A workflow on a different Forgejo/GitHub instance is not supported by workflow expansion
(it auto-disables).

### `with` — inputs

```yaml
jobs:
  caller:
    uses: ./.forgejo/workflows/reusable.yml
    with:
      environment: staging
```

### `secrets` — pass secrets to the callee

```yaml
secrets: inherit                       # pass ALL caller secrets

# or map a selection:
secrets:
  secret: keep_it_private              # key is the callee's secret name
  api_key: ${{ secrets.API_KEY }}      # value is the expression
```

### `enable-openid-connect` per job

Takes precedence over the workflow-level setting.

```yaml
jobs:
  caller:
    uses: ./.forgejo/workflows/reusable.yml
    enable-openid-connect: true
```

See [`security.md`](security.md#oidc-openid-connect).

## Manual dispatch (workflow_dispatch)

Triggered via the Forgejo UI or the API:

```bash
curl -s -X POST -H "Authorization: token $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"ref":"main","inputs":{"deploy":"true"}}' \
  "$BASE/repos/owner/repo/actions/workflows/deploy.yml/dispatches"
```

Input types: `choice` (dropdown, needs `options`), `boolean`, `number`, `string`.
Each may have `description`, `required`, and `default`.

```yaml
on:
  workflow_dispatch:
    inputs:
      logLevel:
        description: 'Log Level'
        required: true
        default: 'warning'
        type: choice
        options:
          - info
          - warning
          - debug
      boolean:
        description: 'Boolean'
        required: false
        type: boolean
      number:
        description: 'Number'
        default: '100'
        type: number
      string:
        description: 'String'
        required: true
        type: string
```

The dispatch body is `DispatchWorkflowOption`: `ref*`, `inputs`, `return_run_info`. See
[`../api/endpoints-actions-admin.md`](../api/endpoints-actions-admin.md#actions-runners-secrets-variables-runs).

## Complete examples

- Reusable workflow + caller: [`templates.md`](templates.md#reusable-workflow)
- Workflow inputs and contexts: [`expressions-and-contexts.md`](expressions-and-contexts.md)
