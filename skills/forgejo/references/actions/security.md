# Security: pull requests, secrets, tokens, and OIDC

## Pull request security

| Event | Token permissions | Secrets available |
|-------|-------------------|-------------------|
| `push` | Write | Yes |
| `pull_request` | **Read-only** | **No** (from forks) |
| `pull_request_target` | Write | Yes (base repo) |

For `pull_request_target`, the workflow runs from the **base branch**; PR workflow
changes are ignored. Use it for writing comments, adding labels, or merging — but do
**not** checkout and run untrusted PR code.

Known risks when interacting with untrusted PR code:

- Leaking `FORGEJO_TOKEN` / `GITHUB_TOKEN`.
- Leaking OIDC request environment variables.
- Tokens persisted by `actions/checkout` unless `persist-credentials: false`.
- Secret exposure via environment inspection.
- Cache poisoning via `actions/cache`.

The safest configuration is to **not checkout the PR code at all**.

## Secrets

- Stored encrypted in the Forgejo database.
- Automatically redacted from logs by the runner.
- Cannot be viewed or modified after creation.
- For `pull_request` from forks: empty — **no secrets available**.
- Never print secrets to output.

Secrets are write-only through the API as well: listing returns names, never values. See
[`../api/endpoints-actions-admin.md`](../api/endpoints-actions-admin.md#actions-runners-secrets-variables-runs).

## Automatic token

A unique token is created for each workflow run and destroyed when it completes.

- **Scope:** read access to the repository and associated repositories.
- **Permissions:** write access (push commits, merge PRs, …).
- **Exception:** `pull_request` from forks → read-only.
- **Side effects:** changes made with this token do **not** trigger new workflows
  (prevents infinite recursion).
- Available as `FORGEJO_TOKEN`, `GITHUB_TOKEN`, `env.GITHUB_TOKEN`,
  `secrets.GITHUB_TOKEN`, `secrets.FORGEJO_TOKEN`.

```yaml
steps:
  - run: |
      curl -X POST \
        -H "Authorization: token $FORGEJO_TOKEN" \
        -H "Content-Type: application/json" \
        -d '{"title":"New Issue","body":"Auto-created"}' \
        "${{ forgejo.api_url }}/repos/${{ forgejo.repository }}/issues"
```

> This token **cannot** push to the package registry — see
> [`artifacts-cache-packages.md`](artifacts-cache-packages.md#package-registry).

For a PAT with broader scopes (packages, admin, other repos), see
[`../api/auth-and-conventions.md`](../api/auth-and-conventions.md).

## OIDC (OpenID Connect)

Enable per-workflow (`enable-openid-connect: true`) or per-job
(`jobs.<id>.enable-openid-connect: true`). Adds `ACTIONS_ID_TOKEN_REQUEST_URL` and
`ACTIONS_ID_TOKEN_REQUEST_TOKEN`.

```bash
curl -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
  "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=exampleCustomAudience"
```

The ID token contains claims like `sub`, `iss`, `aud`, `repository`, `ref`, `sha`,
`actor`, `run_id`, and `workflow_ref`.

OIDC is disabled for `pull_request` events from forked repositories.

## Related

- Fork/PR trigger behavior: [`workflows.md`](workflows.md#onpull_request)
- Workflow/job token fields: [`expressions-and-contexts.md`](expressions-and-contexts.md#the-forgejo-context)
- API tokens and scopes: [`../api/auth-and-conventions.md`](../api/auth-and-conventions.md)
