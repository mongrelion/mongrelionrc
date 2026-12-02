# Troubleshooting and GitHub Actions differences

## Schema validation

Workflows and actions are validated against a schema (Runner v8+). Errors appear in the
web UI when browsing workflows, as warning signs in the Actions list, and in the
"Set up job"/"Complete job" step logs.

## Common issues

| Issue | Solution |
|-------|----------|
| No matching runner online | Check `runs-on` label matches a registered runner |
| Secrets empty | Check if event is `pull_request` from a fork |
| Action depends on Node.js | Use an image with Node.js or install it |
| Cache not working | Ensure runner has cache proxy configured |
| `actions/checkout` on PR target | Checkout defaults to base branch; use explicit `ref` |
| Artifact upload fails | Use v3 or patched v4 upload-artifact |
| Token insufficient permissions | For `pull_request` from fork, use `pull_request_target` |
| OIDC not working | Ensure `enable-openid-connect: true` is set |
| Workflow not triggered on issue comment | It must exist on the **default branch** and the SHA must be the tip of the default branch |
| `container.options: --memory` rejected | Requires runner 11.2.0+ |
| Volumes not mounted | `--volume`/`volumes` restricted to the runner's configured list |
| Step outputs missing | Use `$FORGEJO_OUTPUT`; `GITHUB_OUTPUT` is an alias on modern runners, but `FORGEJO_OUTPUT` is the native name |

## Debugging

```yaml
jobs:
  debug:
    runs-on: docker
    steps:
      - name: Show context
        run: |
          cat <<'EOF'
          ${{ toJSON(forgejo) }}
          EOF
```

Other useful moves:

- Dump `$FORGEJO_EVENT_PATH`: `cat "$FORGEJO_EVENT_PATH"`.
- Print `env | sort` in a scratch step to see which variables the runner actually set.
- Check whether a workflow file is valid before pushing with
  [`forgejo-runner-validate`](artifacts-cache-packages.md#pre-commit-validation).
- If a job hangs, confirm a runner with the exact `runs-on` label is online — the job
  waits indefinitely otherwise.

## Differences from GitHub Actions

Forgejo Actions aims for **familiarity**, not compatibility.

| Aspect | Forgejo Actions | GitHub Actions |
|--------|----------------|----------------|
| Default runner image | Debian bookworm with Node.js | Larger Ubuntu image |
| Workflow directory | `.forgejo/workflows/` | `.github/workflows/` |
| OIDC enablement | `enable-openid-connect: true` | `permissions: id-token: write` |
| Default actions URL | `https://data.forgejo.org` | `https://github.com` |
| Context aliases | `forge` == `forgejo` == `github` | `github` only |
| Environment vars | Both `FORGEJO_*` and `GITHUB_*` | `GITHUB_*` only |
| Container backends | Docker, Podman, LXC, host | Docker only |

### Porting checklist

1. Move `.github/workflows/` → `.forgejo/workflows/` and `.github/actions/` →
   `.forgejo/actions/`.
2. Replace `github.` with `forgejo.` where convenient (`github` still works).
3. Prefer `FORGEJO_OUTPUT` / `FORGEJO_ENV` / `FORGEJO_PATH`; `GITHUB_*` aliases exist.
4. Replace `permissions: id-token: write` with `enable-openid-connect: true`.
5. Fully qualify action URLs if the instance's `DEFAULT_ACTIONS_URL` differs.
6. Re-check artifact/cache action versions against Forgejo compatibility.
7. Re-check runner labels: `ubuntu-latest` on GitHub is not `docker` on Forgejo.
8. Re-test fork PR workflows — secrets and write tokens behave differently.

## Related

- Trigger-specific caveats: [`workflows.md`](workflows.md#events-triggers)
- Security model: [`security.md`](security.md)
- Full workflow examples: [`templates.md`](templates.md)
