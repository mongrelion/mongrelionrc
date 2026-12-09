# API endpoints: Actions, admin, quota, ActivityPub

> Prefer `fjx` for operations (`fjx pr …`, `fjx issue …`, `fjx run …`). These
> recipes are for the long tail that `fjx api` must reach, and for response
> shapes. Do not hand-roll a call `fjx` already implements.

All paths are relative to `/api/v1`. Auth is normally
`Authorization: token $TOKEN`; see [`auth-and-conventions.md`](auth-and-conventions.md).

## Actions: runners, secrets, variables, runs

Actions resources exist at four scopes: **repo** (`/repos/{owner}/{repo}/actions`),
**org** (`/orgs/{org}/actions`), **user** (`/user/actions`), and **global/admin**
(`/admin/actions`). The endpoint shapes are identical per scope.

| Method | Path (repo scope shown) | Purpose |
|--------|--------------------------|---------|
| GET/POST | `.../runners` | List / register runners |
| GET/DELETE | `.../runners/{runner_id}` | Get / delete runner |
| GET | `.../runners/jobs` | Runner jobs |
| GET | `.../runners/registration-token` | ⚠️ deprecated — `POST .../runners` registers directly |
| GET | `.../secrets` | List secrets (names only, no values) |
| PUT | `.../secrets/{secretname}` | Create or update secret (`CreateOrUpdateSecretOption`) |
| DELETE | `.../secrets/{secretname}` | Delete secret |
| GET | `.../variables` | List variables (values included) |
| GET/POST/PUT/DELETE | `.../variables/{variablename}` | Get / create / update / delete variable (`CreateVariableOption` / `UpdateVariableOption`) |

Repo-only Actions endpoints:

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/repos/{owner}/{repo}/actions/runs` | List action runs |
| GET/DELETE | `/repos/{owner}/{repo}/actions/runs/{run_id}` | Get an action run / delete a completed run (delete needs `write:repository`) |
| POST | `/repos/{owner}/{repo}/actions/runs/{run_id}/cancel` | Cancel a pending or running run |
| POST | `/repos/{owner}/{repo}/actions/runs/{run_id}/rerun` | Rerun a finished run (v17) |
| GET | `/repos/{owner}/{repo}/actions/runs/{run_id}/jobs` | Jobs of a run (`ActionTaskResponse`) |
| GET | `/repos/{owner}/{repo}/actions/runs/{run_id}/logs` | ZIP of plaintext logs for every job — `application/zip`, **binary** |
| GET | `/repos/{owner}/{repo}/actions/jobs/{job_id}` | Get one job including its step list (v17) |
| POST | `/repos/{owner}/{repo}/actions/jobs/{job_id}/rerun` | Rerun a completed job and its dependents (v17) |
| GET | `/repos/{owner}/{repo}/actions/jobs/{job_id}/logs` | Plaintext logs of one job — `text/plain` (`attempt` query selects a retry) |
| GET | `/repos/{owner}/{repo}/actions/tasks` | List action tasks |
| POST | `/repos/{owner}/{repo}/actions/workflows/{workflowfilename}/dispatches` | Dispatch a workflow (`DispatchWorkflowOption`) |

### Artifacts (v16+)

Repo artifacts are read with `read:repository`, deleted with `write:repository`:

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/repos/{owner}/{repo}/actions/artifacts` | List the repo's artifacts across all runs (`name`, `page`, `limit`) → `ActionArtifact[]` |
| GET | `/repos/{owner}/{repo}/actions/runs/{run_id}/artifacts` | List artifacts of **one run** (same filters) → `ActionArtifact[]` |
| GET | `/repos/{owner}/{repo}/actions/artifacts/{artifact_id}` | Get one artifact → `ActionArtifact` |
| GET | `/repos/{owner}/{repo}/actions/artifacts/{artifact_id}/zip` | Download the archive — `application/zip`, **binary stream, not JSON** |
| DELETE | `/repos/{owner}/{repo}/actions/artifacts/{artifact_id}` | Mark an artifact for deletion |

Both artifact list endpoints return a **bare JSON array** (no envelope) and set
`X-Total-Count` / `Link`. Use `/runs/{run_id}/artifacts` when you know the run (e.g. right
after a dispatch) and the repo-wide list with `?name=` to find an artifact across runs.
The `/zip` path is the actual download; `archive_download_url` on the model points at it.

### Options and models

- `DispatchWorkflowOption`: `ref*` (git ref), `inputs` (object), `return_run_info`.
- `CreateOrUpdateSecretOption`: `data*`.
- `CreateVariableOption`: `value*`.
- `RegisterRunnerOptions`: `name*`, `description`, `ephemeral`.

The admin runner endpoints use `{runner_id}` (numeric) and let you manage *any* scope's
runners.

### Auth and asymmetries

There is **no separate Actions scope** — the repo Actions API is gated by
`read:repository` / `write:repository` (org by `read/write:organization`, user by
`read/write:user`, admin by `read/write:admin`).

Secrets are effectively **write-only**: listing returns names but never values, and no
endpoint reads a secret back (`PUT` to create/update, `DELETE` to remove). Variables
*are* readable — the list returns values. One asymmetry across scopes: the **user** scope
has no secrets *list* endpoint — only `PUT`/`DELETE .../secrets/{secretname}`.

> The automatic Actions token cannot push packages. See
> [`../actions/artifacts-cache-packages.md`](../actions/artifacts-cache-packages.md#package-registry).

## Admin

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/admin/users` | Search / create users (`CreateUserOption`) |
| GET/PATCH/DELETE | `/admin/users/{username}` | Get / edit / delete a user |
| POST | `/admin/users/{username}/rename` | Rename user |
| POST | `/admin/users/{username}/keys` | Add SSH key to user |
| DELETE | `/admin/users/{username}/keys/{id}` | Remove SSH key |
| GET/POST | `/admin/users/{username}/emails` | List / add user emails |
| DELETE | `/admin/users/{username}/emails` | Delete user emails |
| GET/POST | `/admin/users/{username}/tokens` | List / create user tokens (v17 alias) |
| POST | `/admin/users/{username}/orgs` | Create org on user's behalf |
| POST | `/admin/users/{username}/repos` | Create repo on user's behalf |
| GET | `/admin/users/{username}/quota` | User quota info |
| POST | `/admin/users/{username}/quota/groups` | Set user quota groups |
| GET | `/admin/orgs` | List all orgs |
| GET/POST | `/admin/hooks` | List / create system webhooks |
| GET/PATCH/DELETE | `/admin/hooks/{id}` | Manage system webhook |
| GET/POST | `/admin/actions/runners` | Register/list global runners |
| GET/DELETE | `/admin/actions/runners/{runner_id}` | Get / delete any runner |
| GET | `/admin/actions/runners/jobs` | All runner jobs |
| GET | `/admin/actions/runners/registration-token` | ⚠️ deprecated — `POST /admin/actions/runners` |
| GET | `/admin/runners/jobs` | ⚠️ deprecated — use `/admin/actions/runners/jobs` |
| GET | `/admin/runners/registration-token` | ⚠️ deprecated — `POST /admin/actions/runners` |
| GET | `/admin/cron` | List cron tasks |
| POST | `/admin/cron/{task}` | Run a cron task |
| GET/POST | `/admin/emails` + `/admin/emails/search` | List / search all emails |
| GET/POST | `/admin/quota/groups` | List / create quota groups |
| GET/DELETE | `/admin/quota/groups/{quotagroup}` | Get / delete quota group |
| PUT/DELETE | `/admin/quota/groups/{quotagroup}/rules/{quotarule}` | Add / remove rule from group |
| GET | `/admin/quota/groups/{quotagroup}/users` | Users in quota group |
| PUT/DELETE | `/admin/quota/groups/{quotagroup}/users/{username}` | Add / remove user from group |
| GET/POST | `/admin/quota/rules` | List / create quota rules |
| GET/PATCH/DELETE | `/admin/quota/rules/{quotarule}` | Manage quota rule |
| GET | `/admin/unadopted` | Unadopted repositories |
| POST | `/admin/unadopted/{owner}/{repo}` | Adopt unadopted files |
| DELETE | `/admin/unadopted/{owner}/{repo}` | Delete unadopted files |

`CreateUserOption`: `username*`, `email*`, `password`, `full_name`, `login_name`,
`must_change_password`, `restricted`, `visibility`, `source_id`, `send_notify`,
`created_at`.

## Quota

Quota endpoints at three scopes: `GET /user/quota`, `GET /orgs/{org}/quota`,
`GET /admin/users/{username}/quota`, each with sub-paths:
`/quota/check?subject=...`, `/quota/artifacts`, `/quota/attachments`, `/quota/packages`.

`QuotaInfo` = `{ groups: QuotaGroupList, used: QuotaUsed }`. `QuotaUsed.size` is
`QuotaUsedSize { git, repos, assets }`. Quota subjects include `size:git`,
`size:repos`, `size:assets:packages`, `size:assets:attachments`, `size:assets:all` (and
artifact variants).

## ActivityPub federation

Read-only / protocol endpoints used for federation with other ActivityPub servers.

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/activitypub/actor` | Instance actor |
| POST | `/activitypub/actor/inbox` | Instance inbox |
| POST | `/activitypub/actor/outbox` | Instance outbox |
| GET | `/activitypub/user-id/{user-id}` | User's Person actor |
| GET | `/activitypub/user-id/{user-id}/activities/{activity-id}` | User activity object |
| GET | `/activitypub/user-id/{user-id}/activities/{activity-id}/activity` | Specific activity |
| GET | `/activitypub/user-id/{user-id}/outbox` | User outbox |
| POST | `/activitypub/user-id/{user-id}/inbox` | User inbox |
| GET | `/activitypub/repository-id/{repository-id}` | Repository actor |
| POST | `/activitypub/repository-id/{repository-id}/inbox` | Repository inbox |
| POST | `/activitypub/repository-id/{repository-id}/outbox` | Repository outbox |
| POST | `/user/activitypub/follow` | Follow a remote ActivityPub account (authenticated user) |

## Related

- Auth and scopes: [`auth-and-conventions.md`](auth-and-conventions.md)
- Workflow dispatch syntax: [`../actions/reusable-workflows.md`](../actions/reusable-workflows.md#manual-dispatch-workflow_dispatch)
- Safe secret handling in workflows: [`../actions/security.md`](../actions/security.md)
- Artifact download recipe: [`examples.md`](examples.md#list-a-runs-artifacts-and-download-one)
- Models: [`models.md`](models.md)
