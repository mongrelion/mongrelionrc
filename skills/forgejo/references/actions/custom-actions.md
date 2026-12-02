# Creating and using actions

Actions are reusable procedures living in repositories with an `action.yml`/`action.yaml`
file (or a `Dockerfile`).

Call-site syntax (`uses`, `with`, `with.args`, `with.entrypoint`, pinning) is documented
in [`steps.md`](steps.md#action-call-syntax-uses). This file covers the action definition itself.

## Node action

```yaml
# action.yml
name: 'My Node Action'
description: 'Does something with Node.js'
inputs:
  message:
    description: 'Message to print'
    required: true
    default: 'Hello'
outputs:
  result:
    description: 'Action result'
runs:
  using: 'node20'
  main: 'index.js'
```

Node.js must be present in the runner environment (the default Forgejo runner image
includes it; minimal custom images may not).

## Docker action

```yaml
# action.yml
name: 'My Docker Action'
description: 'Does something in a container'
inputs:
  message:
    description: 'Message to print'
    required: true
runs:
  using: 'docker'
  image: 'Dockerfile'
  args:
    - ${{ inputs.message }}
```

Docker actions only work with Docker/Podman backend runners. At call time,
`with.args` overrides `CMD` and `with.entrypoint` overrides `ENTRYPOINT`.

## Composite action

```yaml
# action.yml
name: 'My Composite Action'
description: 'Runs a series of steps'
inputs:
  message:
    description: 'Message to print'
    default: 'Hello'
runs:
  using: 'composite'
  steps:
    - name: Print message
      run: echo "$MESSAGE"
      shell: bash
      env:
        MESSAGE: ${{ inputs.message }}
```

Composite actions can use other actions and run scripts — ideal for encapsulating
multi-step logic without Docker or Node.js.

## Using actions

```yaml
steps:
  - uses: actions/checkout@v6                                  # DEFAULT_ACTIONS_URL prefix
  - uses: https://code.forgejo.org/actions/checkout@v6         # fully qualified (recommended)
  - uses: docker://code.forgejo.org/actions/some-action:latest # container action
  - uses: ./.forgejo/actions/my-action                         # local action
```

- Prefer fully qualified URLs: the admin may change `DEFAULT_ACTIONS_URL`.
- For local `./` actions, run `actions/checkout` first.
- Pin by commit SHA for security; tags and branches can move.

## Commonly used actions

| Action | Reference | Notes |
|--------|-----------|-------|
| Checkout | `https://data.forgejo.org/actions/checkout@v6` | Required before local actions / repo files |
| Upload artifact | `.../upload-artifact@v4` | Use v3 or a patched v4 for Forgejo compatibility |
| Download artifact | `.../download-artifact@v4` | Same v3/patched-v4 caveat |
| Cache | `.../cache@v4` | Requires the runner to have a cache proxy |
| Setup Node | `https://code.forgejo.org/actions/setup-node@v4` | Common matrix example |
| AWS credentials | `https://code.forgejo.org/aws-actions/configure-aws-credentials@v4` | Use with OIDC |

See [`artifacts-cache-packages.md`](artifacts-cache-packages.md) for the artifact/cache
caveats and [`templates.md`](templates.md) for complete pipelines.
