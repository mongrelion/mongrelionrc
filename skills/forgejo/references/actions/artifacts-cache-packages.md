# Artifacts, cache, packages, and pre-commit validation

## Artifacts

Persist data between jobs or after workflow completion. Expire after 90 days by default.

```yaml
jobs:
  build:
    runs-on: docker
    steps:
      - run: mkdir output && echo "data" > output/data.txt
      - uses: https://code.forgejo.org/actions/upload-artifact@v4
        with:
          name: build-output
          path: output/
  download:
    needs: build
    runs-on: docker
    steps:
      - uses: https://code.forgejo.org/actions/download-artifact@v4
        with:
          name: build-output
      - run: cat output/data.txt
```

> ⚠️ Artifact names are limited to 255 characters. For Forgejo compatibility, use v3 or
> a patched v4 of the upload/download-artifact actions.

Artifacts can also be listed and downloaded over the API — including the raw ZIP stream.
See [`../api/endpoints-actions-admin.md`](../api/endpoints-actions-admin.md#artifacts-v16)
and the download recipe in [`../api/examples.md`](../api/examples.md#list-a-runs-artifacts-and-download-one).

## Cache

Reuse files across workflow runs (dependencies, build artifacts).

```yaml
steps:
  - uses: https://code.forgejo.org/actions/cache@v4
    with:
      path: ~/.cache/pip
      key: ${{ runner.os }}-pip-${{ hashFiles('**/requirements.txt') }}
      restore-keys: |
        ${{ runner.os }}-pip-
```

> ⚠️ If the runner isn't configured with a cache proxy, cache actions fail with
> "Cache action is only supported on GHES version >= 3.5". For Podman, configure the
> runner to use `host.containers.internal` for the cache URL.

## Package registry

```yaml
steps:
  - run: npm publish
    env:
      NODE_AUTH_TOKEN: ${{ secrets.PACKAGE_TOKEN }}   # PAT with write:package
```

> ⚠️ The automatic Actions token (`FORGEJO_TOKEN` / `${{ secrets.FORGEJO_TOKEN }}`)
> authenticates as the `forgejo-actions` pseudo-user and **cannot** write packages. A
> registry push fails with `unauthorized: reqPackageAccess`. This is by design
> ([forgejo#6904](https://codeberg.org/forgejo/forgejo/issues/6904)). Use a manually
> created token with `write:package`, or an Authorized Integration, instead.

## Pre-commit validation

Validate workflow files locally before pushing:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://code.forgejo.org/forgejo/runner
    rev: v11.1.1
    hooks:
      - id: forgejo-runner-validate
```

## Related

- Artifact/cache actions: [`custom-actions.md`](custom-actions.md)
- OIDC for cloud registries: [`security.md`](security.md#oidc-openid-connect)
- API artifacts and packages: [`../api/endpoints-actions-admin.md`](../api/endpoints-actions-admin.md),
  [`../api/endpoints-repos.md`](../api/endpoints-repos.md#packages)
