# Authentication and API conventions

> Prefer `fjx` for operations (`fjx pr …`, `fjx issue …`, `fjx run …`). These
> recipes are for the long tail that `fjx api` must reach, and for response
> shapes. Do not hand-roll a call `fjx` already implements.

Forgejo's REST API is a superset of the Gitea 1.22 API. The reference instance runs
**17.0.0+gitea-1.22.0**; the endpoint tables in this skill were assembled against
**16.0.4**, and v17 additions are marked inline.

| Thing | Value |
|-------|-------|
| Base URL | `$FORGEJO_URL` (required environment variable) |
| API prefix | `/api/v1` |
| Swagger UI | `$FORGEJO_URL/api/swagger` |
| Raw OpenAPI spec (Swagger 2.0) | `$FORGEJO_URL/swagger.v1.json` |

Set `FORGEJO_URL` to the instance's base URL — no trailing slash, no `/api/v1` suffix:

```bash
export FORGEJO_URL='https://forgejo.example.org'
```

There is no built-in default; without it, the examples below have no host to call.

Live spec (2026-10-23): **331 paths / 512 operations / 248 models**, sha256
`e1e483eb1782c620d92b1106e13089258e654af93ac7be4e894a9c49867df438`.
The v16.0.4 baseline was 326 paths / 506 operations / 246 models. Swagger counts one
*operation* per method+path pair, so a single path can contribute several operations.
Never quote a bare "endpoint" count.

When a detail is not covered here, fetch the raw spec and grep it:

```bash
curl -s "${FORGEJO_URL}/swagger.v1.json" -o /tmp/swagger.json
python3 -c "import json; d=json.load(open('/tmp/swagger.json')); \
print(json.dumps(d['paths']['/repos/{owner}/{repo}/issues']['get'], indent=2))"
```

## Authentication

The spec defines five security schemes:

| Scheme (spec name) | Header/param | Notes |
|--------------------|--------------|-------|
| `AuthorizationHeaderToken` (preferred) | `Authorization: token <TOKEN>` | Personal access token. The keyword `token` and a space are required. |
| `BasicAuth` | `Authorization: Basic base64(user:pass)` | Username + password. Add `X-FORGEJO-OTP` when 2FA is on. |
| `SudoHeader` (admin) | `Sudo: <username>` | Act as another user. |
| `SudoParam` (admin) | `?sudo=<username>` | Same, as a query parameter. |
| `TOTPHeader` | `X-FORGEJO-OTP: <code>` | Combined with BasicAuth for 2FA users. |

```bash
# Token auth — the normal way
curl -H "Authorization: token $TOKEN" "${FORGEJO_URL}/api/v1/user"

# Basic auth
curl -u alice:secret "${FORGEJO_URL}/api/v1/user"

# Admin impersonating another user
curl -H "Authorization: token $ADMIN_TOKEN" -H "Sudo: bob" "${FORGEJO_URL}/api/v1/user"
```

> `Bearer` is **not** accepted for API tokens — use `token <TOKEN>`.

### Token scopes

Create tokens in the web UI (Settings → Applications) or via API. Scopes are
`read`/`write` pairs per route group (`write` also covers the `read` routes):

| Scope group | Routes |
|-------------|--------|
| `read:user` / `write:user` | `/user/*`, `/users/*` |
| `read:organization` / `write:organization` | `/orgs/*`, `/teams/*` |
| `read:repository` / `write:repository` | `/repos/*` except `/repos/issues/*` (includes the repo actions API) |
| `read:issue` / `write:issue` | `issues/*`, `labels/*`, `milestones/*` |
| `read:package` / `write:package` | `/packages/*` |
| `read:notification` / `write:notification` | `/notifications/*` |
| `read:misc` / `write:misc` | miscellaneous and settings routes |
| `read:admin` / `write:admin` | `/admin/*` (admin accounts only) |
| `read:activitypub` / `write:activitypub` | ActivityPub routes |

Bare group names (`repository`, `issue`, …) and `all` are also accepted; `all` grants
everything. There is **no `sudo` scope** and **no `read:action`/`write:action`** — the
Actions API rides on `repository`/`organization`/`user`/`admin`. `write:package` is
currently identical to `read:package`.

**Repository-scoped tokens**: when creating a token choose *Repository access* →
**Specific repositories** and list the repos (`RepoTargetOption { owner*, name* }`).
Such tokens are limited to `read:repository`, `write:repository`, `read:issue`, and
`write:issue`; any other scope is rejected with *"Access tokens with specified
repositories can only be used with the read:issue, write:issue, read:repository, and
write:repository scopes."* Packages are scoped to an **owner**, not a repository, so a
`write:package` token remains owner-wide across that owner's packages
([forgejo#13051](https://codeberg.org/forgejo/forgejo/issues/13051)).

Generate a token for another user (admin) with `POST /users/{username}/tokens` (or the
v17 alias `POST /admin/users/{username}/tokens`). Body:
`CreateAccessTokenOption { name*, scopes[], repositories[] }`; the response returns the
`sha1` value — show it to the user only once, it cannot be re-read.

## API conventions

### Base path and routing

Everything is under `/api/v1`. Path segments use `{owner}` (user or org name) and
`{repo}` (repository name) — names, not numeric IDs. A few endpoints use numeric
`{id}` (repo by id, team by id). `{index}` is the repo-local issue/PR number, not the
global `id`.

### Request / response formats

- **Consumes**: `application/json`, `text/plain`
- **Produces**: `application/json`, `text/html`
- Send JSON bodies with `Content-Type: application/json`. Some endpoints (e.g. raw
  markdown rendering) accept `text/plain`.
- List endpoints usually return a bare JSON array. The v16 artifact list endpoints also
  return a bare array with `X-Total-Count` / `Link` headers.

### Pagination

List endpoints use `page` (1-based, default `1`) and `limit` (page size; instance
default/max apply — see `GET /settings/api` → `default_paging_num`, `max_response_items`).
On this instance `GET /settings/api` reports `default_paging_num: 30` and
`max_response_items: 50`.

Response headers carry totals: `X-Total-Count` (total items), and often `X-Page`,
`X-PerPage`, `X-Pagination-Count`, plus `Link` for next/prev pages.

```bash
curl -i -H "Authorization: token $TOKEN" \
  "${FORGEJO_URL}/api/v1/repos/owner/repo/issues?state=open&page=2&limit=20"
```

### Errors

Every error body is `{ "message": "...", "url": "...docs..." }`. Common status codes:

| Code | Meaning | Swagger response name |
|------|---------|----------------------|
| 400 | Bad request | `error` |
| 401 | Unauthorized / bad credentials | `unauthorized` |
| 403 | Forbidden | `forbidden` |
| 404 | Not found | `notFound` |
| 409 | Conflict (e.g. duplicate) | `conflict` |
| 422 | Validation error | `validationError` |
| 500 | Server error | `internalServerError` |

Always inspect the HTTP status code and `message` field before assuming success. On 429,
back off and retry.

### Timestamps and identifiers

- Timestamps are RFC 3339 (`YYYY-MM-DDTHH:MM:SS±HH:MM`), sometimes just a date
  (deadlines: "only the date will be taken into account").
- IDs are `int64`.
- Content/file payloads (`content`, `content_base64`) are **base64-encoded** strings.
- Repository `object_format_name` is `sha1` or `sha256`.

### Version deltas

**v15 → v16 changes (still in force):**

- **Mirror SSRF hardening (breaking)** — Git now runs with `http.followRedirects=false`;
  a mirror whose remote was renamed/transferred (previously reachable via HTTP redirect)
  now errors. Re-point such mirrors at the new location.
- **Avatar EXIF stripping removed** — `POST /user/avatar` no longer scrubs EXIF metadata.
- **Containerized `REVERSE_PROXY_TRUSTED_PROXIES`** no longer defaults to `*`, so
  `ENABLE_REVERSE_PROXY_AUTHENTICATION` + `X-WebAuth-User` needs an explicit
  trusted-proxy list or it is ignored.
- **Skipped checks** are reported as `skipped` (a `CommitStatusState` value with the
  lowest priority), not `success`.
- **Actions scope** — the repo actions API is reached with `read:repository` /
  `write:repository`; there is no `read:action`/`write:action` scope.
- **Authorized Integrations** (v16) authenticate API and Git access with externally
  signed JWTs. They expose **no REST endpoints** — configure them at Settings →
  Authorized Integrations, then use the resulting JWT as a token.

**v16 → v17 additions observed on the live spec (2026-10-23):**

- Issue locking: `PUT` / `DELETE /repos/{owner}/{repo}/issues/{index}/lock`.
- Workflow re-runs: `POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun` and
  `POST /repos/{owner}/{repo}/actions/jobs/{job_id}/rerun`.
- Single job details: `GET /repos/{owner}/{repo}/actions/jobs/{job_id}`.
- Admin token aliases: `GET`/`POST /admin/users/{username}/tokens`.
- Team activity feeds: `GET /teams/{id}/activities/feeds`.

This is not an exhaustive v17 audit — grep the live spec before relying on a v16-only
behavior.

### Deprecated operations

The server flags these `deprecated: true`. They still work but will be removed — do not
build on them.

| Method | Path | Use instead |
|--------|------|-------------|
| GET | `/admin/actions/runners/registration-token` | `POST /admin/actions/runners` |
| GET | `/admin/runners/registration-token` | `POST /admin/actions/runners` |
| GET | `/orgs/{org}/actions/runners/registration-token` | `POST /orgs/{org}/actions/runners` |
| GET | `/repos/{owner}/{repo}/actions/runners/registration-token` | `POST /repos/{owner}/{repo}/actions/runners` |
| GET | `/user/actions/runners/registration-token` | `POST /user/actions/runners` |
| GET | `/admin/runners/jobs` | `GET /admin/actions/runners/jobs` |
| POST | `/org/{org}/repos` | `POST /orgs/{org}/repos` |
| PATCH | `/repos/{owner}/{repo}/issues/{index}/comments/{id}` | `PATCH /repos/{owner}/{repo}/issues/comments/{id}` |
| DELETE | `/repos/{owner}/{repo}/issues/{index}/comments/{id}` | `DELETE /repos/{owner}/{repo}/issues/comments/{id}` |
| GET | `/repos/{owner}/{repo}/times/{user}` | `GET /repos/{owner}/{repo}/times?user={user}` |

The six `.../runners/registration-token` endpoints carry the spec note *"deprecated in
Forgejo 15 … use the web UI or `.../runners` instead"* — register the runner directly by
`POST`ing `RegisterRunnerOptions`; the registration-token handshake is no longer needed.

## Where to go next

- Endpoint tables: [`endpoints-repos.md`](endpoints-repos.md),
  [`endpoints-issues-prs.md`](endpoints-issues-prs.md),
  [`endpoints-users-orgs.md`](endpoints-users-orgs.md),
  [`endpoints-actions-admin.md`](endpoints-actions-admin.md)
- Models and enums: [`models.md`](models.md)
- curl recipes and traps: [`examples.md`](examples.md)
