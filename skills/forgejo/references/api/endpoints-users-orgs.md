# API endpoints: users, organizations, teams, activity feeds

> Prefer `fjx` for operations (`fjx pr …`, `fjx issue …`, `fjx run …`). These
> recipes are for the long tail that `fjx api` must reach, and for response
> shapes. Do not hand-roll a call `fjx` already implements.

All paths are relative to `/api/v1`. Auth is normally
`Authorization: token $TOKEN`; see [`auth-and-conventions.md`](auth-and-conventions.md).

## Users

Authenticated-user (`/user`) and public (`/users/{username}`) endpoints.

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/user` | Authenticated user |
| GET | `/user/settings` | Account settings |
| PATCH | `/user/settings` | Update settings (`UserSettingsOptions`) |
| GET | `/users/search` | Search users (`q`, `uid`, `sort`, `page`, `limit`) |
| GET | `/users/{username}` | A user's public profile |
| GET | `/users/{username}/repos` | Repos owned by a user |
| GET | `/users/{username}/orgs` | User's organizations |
| GET | `/users/{username}/orgs/{org}/permissions` | User's perms in an org |
| GET | `/users/{username}/followers` / `/following` / `/following/{target}` | Follow graph |
| GET | `/users/{username}/starred` / `/subscriptions` | Starred / watched repos |
| GET | `/users/{username}/keys` / `/gpg_keys` | Public / GPG keys |
| GET | `/users/{username}/heatmap` | Contribution heatmap data |
| GET | `/users/{username}/activities/feeds` | Activity feed |
| GET/POST | `/users/{username}/tokens` | List / create access tokens (admin) |
| DELETE | `/users/{username}/tokens/{token}` | Delete a token (admin) |

Authenticated-user actions (the current account):

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/user/emails` | List / add email addresses |
| DELETE | `/user/emails` | Delete email addresses |
| GET/POST | `/user/keys` | List / create SSH public keys |
| GET/DELETE | `/user/keys/{id}` | Get / delete a key |
| GET/POST | `/user/gpg_keys` | List / add GPG keys |
| GET/DELETE | `/user/gpg_keys/{id}` | Get / delete a GPG key |
| GET | `/user/gpg_key_token` / POST `/user/gpg_key_verify` | GPG verification helpers |
| GET/POST | `/user/repos` | List / create own repos |
| GET | `/user/starred` + PUT/DELETE/GET `/user/starred/{owner}/{repo}` | Star / unstar |
| GET | `/user/subscriptions` | Watched repos |
| GET | `/user/orgs` | Current user's orgs |
| GET | `/user/teams` | Teams the user belongs to |
| GET/PUT/DELETE | `/user/following/{username}` (+ GET `/user/followers`, `/following`) | Follow / unfollow |
| PUT/DELETE | `/user/block/{username}` / `/user/unblock/{username}` | Block / unblock users |
| GET | `/user/list_blocked` | Blocked users |
| POST/DELETE | `/user/avatar` | Update / delete avatar |
| GET/POST | `/user/applications/oauth2` | List / create OAuth2 apps |
| GET/PATCH/DELETE | `/user/applications/oauth2/{id}` | Manage an OAuth2 app |
| GET | `/user/times` | Tracked time across repos |
| GET | `/user/stopwatches` | Active stopwatches |
| GET/POST | `/user/hooks` | List / create the authenticated user's webhooks |
| GET/PATCH/DELETE | `/user/hooks/{id}` | Get / edit / delete a user webhook |

> Admin token management also has v17 aliases at
> `/admin/users/{username}/tokens` — see
> [`endpoints-actions-admin.md`](endpoints-actions-admin.md#admin).
>
> Quota for the authenticated user (`/user/quota`) is documented in
> [`endpoints-actions-admin.md`](endpoints-actions-admin.md#quota).

## Organizations and teams

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/orgs` | List all orgs / create org (`CreateOrgOption`) |
| GET/PATCH/DELETE | `/orgs/{org}` | Get / edit / delete an org |
| POST | `/orgs/{org}/rename` | Rename org (`RenameOrgOption`) |
| GET | `/orgs/{org}/members` | List members |
| GET/DELETE | `/orgs/{org}/members/{username}` | Check / remove member |
| GET | `/orgs/{org}/public_members` | Public members |
| GET/PUT/DELETE | `/orgs/{org}/public_members/{username}` | Check / publicize / conceal |
| GET/POST | `/orgs/{org}/repos` | List / create org repos |
| GET/POST | `/orgs/{org}/labels` | List / create org labels |
| GET/PATCH/DELETE | `/orgs/{org}/labels/{id}` | Manage an org label |
| GET/POST | `/orgs/{org}/teams` | List / create teams (`CreateTeamOption`) |
| GET | `/orgs/{org}/teams/search` | Search teams |
| GET/PATCH/DELETE | `/teams/{id}` | Get / edit / delete a team |
| GET | `/teams/{id}/members` | Team members |
| GET/PUT/DELETE | `/teams/{id}/members/{username}` | Check / add / remove member |
| GET | `/teams/{id}/repos` | Team's repos |
| GET/PUT/DELETE | `/teams/{id}/repos/{org}/{repo}` | Check / add / remove repo from team |
| GET/POST | `/orgs/{org}/hooks` | List / create org webhooks |
| GET/PATCH/DELETE | `/orgs/{org}/hooks/{id}` | Manage an org webhook |
| POST/DELETE | `/orgs/{org}/avatar` | Update / delete org avatar |
| PUT/DELETE | `/orgs/{org}/block/{username}` / `/unblock/{username}` | Block / unblock users |
| GET | `/orgs/{org}/list_blocked` | Blocked users |
| GET | `/orgs/{org}/activities/feeds` | Org activity feed |
| GET | `/orgs/{org}/quota` + `/quota/check`, `/quota/artifacts`, `/quota/attachments`, `/quota/packages` | Org quota |

> Org-scoped Actions endpoints (`/orgs/{org}/actions/...`) are documented in
> [`endpoints-actions-admin.md`](endpoints-actions-admin.md#actions-runners-secrets-variables-runs).

## Activity feeds

`GET /{scope}/activities/feeds` returns `Activity[]`. Scopes:

| Scope | Path |
|-------|------|
| Repository | `/repos/{owner}/{repo}/activities/feeds` |
| Organization | `/orgs/{org}/activities/feeds` |
| Team (v17) | `/teams/{id}/activities/feeds` |
| User | `/users/{username}/activities/feeds` |

`Activity` fields: `id`, `op_type` (enum of ~29 values: `create_repo`, `star_repo`,
`commit_repo`, `create_issue`, `create_pull_request`, `merge_pull_request`,
`close_issue`, `publish_release`, `push_tag`, `delete_branch`, …), `act_user`,
`act_user_id`, `repo`, `repo_id`, `comment`, `ref_name`, `content`, `is_private`,
`created`.

## Related

- Admin user management: [`endpoints-actions-admin.md`](endpoints-actions-admin.md#admin)
- Models (`User`, `Organization`, `Team`, `Activity`): [`models.md`](models.md)
- Examples: [`examples.md`](examples.md)
