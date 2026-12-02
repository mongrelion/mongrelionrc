---
name: forgejo
description: >
  Forgejo expert for self-hosted Git: Forgejo Actions CI/CD and the Forgejo REST API.
  Actions track: workflow files (.forgejo/workflows), triggers, jobs, matrices,
  containers, services, expressions and contexts, reusable workflows, custom actions,
  artifacts, cache, secrets, OIDC, runner security, troubleshooting. API track: token
  auth and scopes, pagination and errors, endpoint reference (repos, issues, PRs,
  releases, git data, packages, notifications, admin, Actions runs/artifacts), models,
  and curl recipes. Use when writing or debugging pipelines, automating a Forgejo
  instance over HTTP (base URL from `$FORGEJO_URL` + `/api/v1`), or when a task spans both.
  Covers the Forgejo v16 API plus v17 additions; the live instance runs v17.
allowed-tools: Bash, Read, Write, Edit
metadata:
  color: orange
  emoji: ⚙️
  vibe: CI/CD and the API that drives it — workflow YAML to HTTP.
---

# Forgejo

Forgejo has two very different surfaces. They share an instance and a token story, but
almost nothing else:

| Track | Use for | Where |
|-------|---------|-------|
| **Actions** | Anything expressed as YAML in `.forgejo/workflows/` — CI pipelines, runners, artifacts | `references/actions/` |
| **REST API** | Anything over HTTP under `/api/v1` — scripts, integrations, automation | `references/api/` |

`SKILL.md` is the router. Read only the leaf file(s) a task needs.

## Reference environment

| Thing | Value |
|-------|-------|
| Live instance | `$FORGEJO_URL` (required environment variable) |
| Server version | `17.0.0+gitea-1.22.0` (`GET /api/v1/version`, 2026-10-23) |
| API base | `$FORGEJO_URL/api/v1` |
| Swagger UI | `$FORGEJO_URL/api/swagger` |
| Raw OpenAPI spec | `$FORGEJO_URL/swagger.v1.json` |
| Workflow directory | `.forgejo/workflows/` |
| Default actions URL | `https://data.forgejo.org` (`DEFAULT_ACTIONS_URL`) |
| Official actions | `https://code.forgejo.org/actions/` |
| Documentation | `https://forgejo.org/docs/latest/` |

> **Required:** export `FORGEJO_URL` as the instance's base URL — no trailing slash and
> no `/api/v1` suffix, e.g. `export FORGEJO_URL='https://forgejo.example.org'`. The
> examples below assume it is set; there is no built-in default.

> `$FORGEJO_URL` hosts **your** repositories and API. `data.forgejo.org` and
> `code.forgejo.org` only host the official actions/workflows referenced from `uses:`.
> Never send local-instance API calls to those hosts.

## Actions track — task routing

| Task | Read |
|------|------|
| Write a workflow; choose triggers; defaults, env, concurrency | `references/actions/workflows.md` |
| Job graph: `needs`, `if`, outputs, timeout, matrix, `runs-on` | `references/actions/jobs.md` |
| Containers, sidecar services, volumes, registry credentials | `references/actions/containers-and-services.md` |
| Step syntax: `run`, `shell`, `working-directory`, `continue-on-error` | `references/actions/steps.md` |
| Expressions, functions, contexts, `forgejo.*`, `FORGEJO_*` | `references/actions/expressions-and-contexts.md` |
| Reusable workflows, `workflow_call`, `workflow_dispatch` | `references/actions/reusable-workflows.md` |
| Author a node/docker/composite action; pin action versions | `references/actions/custom-actions.md` |
| Artifacts, cache, package registry, pre-commit validation | `references/actions/artifacts-cache-packages.md` |
| Fork-PR permissions, secrets, OIDC, automatic token | `references/actions/security.md` |
| A run fails; schema error; porting from GitHub Actions | `references/actions/troubleshooting.md` |
| Start from a working pipeline | `references/actions/templates.md` |

## REST API track — task routing

| Task | Read |
|------|------|
| Auth header, PAT scopes, repo-scoped tokens, 2FA, sudo | `references/api/auth-and-conventions.md` |
| Pagination, errors, base64, v16→v17 changes, deprecated ops | `references/api/auth-and-conventions.md` |
| Repos, files, branches/tags/commits, releases, wiki, protections, packages | `references/api/endpoints-repos.md` |
| Issues, labels, milestones, PRs, reviews, comments, notifications | `references/api/endpoints-issues-prs.md` |
| Users, orgs, teams, activity feeds | `references/api/endpoints-users-orgs.md` |
| Action runs/artifacts/logs/secrets/vars, admin, quota, federation | `references/api/endpoints-actions-admin.md` |
| Field names, types, enums | `references/api/models.md` |
| Ready-made curl recipes and traps | `references/api/examples.md` |

## Cross-track tasks

| Task | Read |
|------|------|
| Dispatch, watch, cancel, or re-run a workflow over HTTP | `references/api/endpoints-actions-admin.md` + `references/api/examples.md` |
| Fetch run logs or download artifacts over HTTP | `references/api/endpoints-actions-admin.md` + `references/api/examples.md` |
| Create commit statuses from an external CI | `references/api/endpoints-repos.md` + `references/api/examples.md` |
| Choose between a PAT and the automatic `FORGEJO_TOKEN` | `references/actions/security.md` + `references/api/auth-and-conventions.md` |
| Publish packages from CI | `references/actions/artifacts-cache-packages.md` + `references/api/examples.md` |
| Manage Actions secrets/variables via API | `references/api/endpoints-actions-admin.md` |
| Port a GitHub Actions workflow | `references/actions/troubleshooting.md` |

## Golden rules

1. Workflows live in `.forgejo/workflows/`, not `.github/workflows/`; local actions live
   in `.forgejo/actions/`.
2. Prefer fully qualified action URLs and pin by commit SHA:
   `https://data.forgejo.org/actions/checkout@<sha>`.
3. `pull_request` from a fork gets **no secrets** and a **read-only** `FORGEJO_TOKEN`.
   Never check out and run untrusted PR code under `pull_request_target`.
4. API tokens use `Authorization: token <PAT>` — `Bearer` is **not** accepted.
5. API file writes are base64; updates/deletes require the blob `sha` from the last read.
6. `{index}` is the repo-local issue/PR number; `{owner}`/`{repo}` are names, not IDs.
7. Pagination is instance-capped (default 30, max 50 here). Pass `limit` and read
   `X-Total-Count`.
8. The Actions automatic token **cannot** push packages. Use a PAT with `write:package`.
9. Don't guess API shapes — grep the live spec (below).

## Ground truth

The OpenAPI spec wins over any prose, including this skill:

```bash
curl -s "${FORGEJO_URL}/swagger.v1.json" -o /tmp/swagger.json
curl -s "${FORGEJO_URL}/api/v1/version"

# Inspect one operation exactly as the server defines it
python3 -c "import json; d=json.load(open('/tmp/swagger.json')); \
print(json.dumps(d['paths']['/repos/{owner}/{repo}/issues']['get'], indent=2))"
```

Live spec (2026-10-23): **331 paths / 512 operations / 248 models**. The endpoint tables
were assembled against v16.0.4 (326/506/246); v17 additions are marked inline. When this
skill and the spec disagree, the spec wins.

## File map

```
forgejo/
├── SKILL.md
└── references/
    ├── actions/
    │   ├── workflows.md                  # file structure, triggers, defaults, env, concurrency
    │   ├── jobs.md                       # needs/if/outputs/timeout/name/matrix
    │   ├── containers-and-services.md    # container.*, services.*, volumes, registry creds
    │   ├── steps.md                      # run/shell/cwd/id/if/uses/with/env/continue-on-error
    │   ├── expressions-and-contexts.md   # ${{ }}, functions, contexts, forgejo.*, FORGEJO_*
    │   ├── reusable-workflows.md         # workflow_call/workflow_dispatch, jobs.uses/with/secrets
    │   ├── custom-actions.md             # action.yml: node, docker, composite; pinning
    │   ├── artifacts-cache-packages.md   # artifacts, cache, package registry, pre-commit
    │   ├── security.md                   # PR security, secrets, automatic token, OIDC
    │   ├── troubleshooting.md            # schema errors, common issues, GH→Forgejo differences
    │   └── templates.md                  # five copy-paste pipelines
    └── api/
        ├── auth-and-conventions.md       # auth, scopes, pagination, errors, version deltas
        ├── endpoints-repos.md            # meta, repos, git data, contents, releases, wiki, packages
        ├── endpoints-issues-prs.md       # issues, labels, milestones, PRs, reviews, notifications
        ├── endpoints-users-orgs.md       # users, orgs, teams, activity feeds
        ├── endpoints-actions-admin.md    # Actions runs/artifacts, admin, quota, federation
        ├── models.md                     # data models + enums
        └── examples.md                   # curl recipes + tips/traps
```
