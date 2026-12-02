# Jobs, dependencies, and matrices

Each job runs in a different container and shares nothing with other jobs. Jobs run in
parallel unless ordered by `needs`.

| Job key | Covered here |
|---------|--------------|
| `runs-on`, `if`, `needs`, `timeout-minutes`, `outputs`, `name`, `strategy` | this file |
| `container`, `services` | [`containers-and-services.md`](containers-and-services.md) |
| `uses`, `with`, `secrets`, `enable-openid-connect` (reusable workflows) | [`reusable-workflows.md`](reusable-workflows.md) |

## `runs-on` — runner label

```yaml
jobs:
  test:
    runs-on: docker       # sent to runners with the "docker" label
```

Labels differentiate:

- running environment (docker, podman, lxc, host, …)
- default image (ubuntu-latest, alpine-latest, …)
- architecture (arm, x86_64, …)
- hardware (nvidia-gpu, big-ram, …)

Available labels: `/{owner}/{repo}/settings/actions/runners`. If no matching runner is
online, the job halts until one comes online.

> `runs-on` is typically required, but **optional** if the job defines `uses` (reusable
> workflow) — omitting it enables workflow expansion (see
> [`reusable-workflows.md`](reusable-workflows.md#workflow-expansion)).

## `if` — conditional job

```yaml
jobs:
  build:
    if: forgejo.ref == 'refs/heads/main'
    steps:
      - run: echo only on main
```

`jobs.<id>.if` may use `env`, `forgejo`, `inputs`, `needs`, `secrets`, and `vars`; the
status functions `always`, `cancelled`, `failure`, and `success` are available.

## `needs` — job dependencies

Single string or array. All listed jobs must complete **successfully** first.

```yaml
jobs:
  lint:
    steps:
      - run: echo linting
  build:
    needs:
      - lint
    steps:
      - run: echo only after linting
```

## `timeout-minutes`

```yaml
jobs:
  test:
    runs-on: docker
    timeout-minutes: 1
    steps:
      - run: sleep 2m
      - run: echo will never run
```

## `outputs`

Outputs written to `$FORGEJO_OUTPUT`, consumable by downstream jobs via `needs`.

```yaml
jobs:
  job1:
    runs-on: docker
    outputs:
      job1output: ${{ steps.step1.outputs.value }}
    steps:
      - id: step1
        run: echo "value=value1" >> $FORGEJO_OUTPUT
  job2:
    needs: [job1]
    runs-on: docker
    steps:
      - run: test "${{ needs.job1.outputs.job1output }}" = "value1"
```

`$GITHUB_OUTPUT` is an alias, but prefer `$FORGEJO_OUTPUT`. Multiline output syntax is in
[`expressions-and-contexts.md`](expressions-and-contexts.md#steps).

## `name`

Job display name. Defaults to `<job_id>`. Expressions are interpolated:

```yaml
jobs:
  test:
    name: jobname-${{ vars.SOME }}
```

> With a matrix, ensure `name` evaluates to a **unique** name per job (e.g.
> `name-${{ matrix.variant }}-${{ matrix.node }}`).

## `strategy.matrix`

Generates one job per matrix cell.

```yaml
jobs:
  test:
    runs-on: self-hosted
    strategy:
      matrix:
        variant: ['bookworm', 'bullseye']
        node: ['18', '20']
    steps:
      - uses: https://code.forgejo.org/actions/setup-node@v4
        with:
          node-version: '${{ matrix.node }}'
```

Matrix objects can nest:

```yaml
matrix:
  info:
    - version: v1.22
      branch: next
# ${{ matrix.info.version }}
```

Dynamic matrices via `fromJSON`:

```yaml
jobs:
  matrix-generator:
    runs-on: docker
    outputs:
      variants: ${{ steps.generate_matrix.outputs.variants }}
    steps:
      - id: generate_matrix
        run: echo 'variants=["bookworm", "bullseye"]' >> $FORGEJO_OUTPUT
  test:
    needs: matrix-generator
    runs-on: docker
    strategy:
      matrix:
        variant: ${{ fromJSON(needs.matrix-generator.outputs.variants) }}
    steps:
      - uses: https://code.forgejo.org/actions/setup-node@v4
        with:
          node-version: '${{ matrix.node }}'
```

Also available:

- `strategy.fail-fast` — cancel remaining jobs when one fails.
- `strategy.max-parallel` — cap how many matrix jobs run at once.

`jobs.<id>.strategy` may use `forgejo`, `inputs`, `needs`, and `vars`.

## Job context availability

The `jobs.<id>.outputs.<out>` key can use `env`, `forgejo`, `inputs`, `job`, `matrix`,
`needs`, `runner`, `secrets`, `steps`, `strategy`, and `vars` — but no functions. The full
matrix of context availability per workflow key is in
[`expressions-and-contexts.md`](expressions-and-contexts.md#context-availability).
