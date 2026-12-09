# API endpoints: meta, repositories, git data, contents, releases, wiki, packages

> Prefer `fjx` for operations (`fjx pr …`, `fjx issue …`, `fjx run …`). These
> recipes are for the long tail that `fjx api` must reach, and for response
> shapes. Do not hand-roll a call `fjx` already implements.

All paths are relative to `/api/v1`. Auth is normally
`Authorization: token $TOKEN`; see [`auth-and-conventions.md`](auth-and-conventions.md).

> Activity feeds at repo scope are in [`endpoints-users-orgs.md`](endpoints-users-orgs.md#activity-feeds).
> Repo notifications are in [`endpoints-issues-prs.md`](endpoints-issues-prs.md#notifications).

## Meta, settings, templates

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/version` | Server version string |
| GET | `/nodeinfo` | NodeInfo (federation metadata) |
| GET | `/signing-key.gpg` | Instance default GPG signing key |
| GET | `/signing-key.ssh` | Instance default SSH signing key |
| GET | `/settings/api` | API settings (paging defaults, max blob size) |
| GET | `/settings/attachment` | Attachment settings |
| GET | `/settings/repository` | Repository feature toggles |
| GET | `/settings/ui` | UI settings |
| GET | `/actions/run` | The workflow run the calling automatic token belongs to (v16) |
| POST | `/markdown` | Render markdown (JSON `MarkdownOption`) → HTML string |
| POST | `/markdown/raw` | Render markdown (`text/plain` body) → HTML string |
| POST | `/markup` | Render a markup document (org-mode, asciidoc, etc.) |
| GET | `/gitignore/templates` | List gitignore template names |
| GET | `/gitignore/templates/{name}` | A specific gitignore template |
| GET | `/licenses` | List license templates |
| GET | `/licenses/{name}` | A specific license template |
| GET | `/label/templates` | List label template names |
| GET | `/label/templates/{name}` | Labels in a template |

`POST /markdown` body: `{ "text": "**hi**", "mode": "gfm" }` (`mode`: `comment`,
`gfm`, `markdown`; optional `context` and `wiki` boolean). Response is a raw HTML string.

## Repositories

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/user/repos` | Create repo for authenticated user |
| POST | `/org/{org}/repos` | Create repo in an org — ⚠️ deprecated, use `POST /orgs/{org}/repos` |
| POST | `/repos/migrate` | Migrate/clone a remote repo (`MigrateRepoOptions`) |
| POST | `/repos/{template_owner}/{template_repo}/generate` | Create repo from template |
| GET | `/repos/search` | Search repos (`q`, `topic`, `uid`, `mode`, `sort`, `order`, …) |
| GET | `/repositories/{id}` | Get repo by numeric id |
| GET | `/topics/search` | Search topics |
| GET | `/repos/{owner}/{repo}` | Get repo |
| PATCH | `/repos/{owner}/{repo}` | Edit repo (`EditRepoOption`) |
| DELETE | `/repos/{owner}/{repo}` | Delete repo |
| POST | `/repos/{owner}/{repo}/transfer` | Transfer ownership (`TransferRepoOption`) |
| POST | `/repos/{owner}/{repo}/transfer/accept` | Accept pending transfer |
| POST | `/repos/{owner}/{repo}/transfer/reject` | Reject pending transfer |
| GET | `/repos/{owner}/{repo}/archive/{archive}` | Download archive (`{archive}` = `zip` or `tar.gz`) |
| POST | `/repos/{owner}/{repo}/mirror-sync` | Sync a mirror |
| GET | `/repos/{owner}/{repo}/sync_fork` + `/sync_fork/{branch}` | Fork sync status |
| POST | `/repos/{owner}/{repo}/sync_fork` + `/sync_fork/{branch}` | Sync fork branch |
| POST | `/repos/{owner}/{repo}/convert` | Convert mirror → normal repo |
| POST | `/repos/{owner}/{repo}/diffpatch` | Apply a diff patch |
| GET | `/repos/{owner}/{repo}/forks` / POST `/forks` | List / fork |
| GET | `/repos/{owner}/{repo}/languages` | Language byte counts |
| GET | `/repos/{owner}/{repo}/stargazers` / `/subscribers` | Stars / watchers |
| GET/PUT/DELETE | `/repos/{owner}/{repo}/subscription` | Watch / unwatch state |
| GET/PUT/DELETE | `/repos/{owner}/{repo}/topics` (+ `/{topic}`) | List / replace / add / remove topics |
| GET/PUT/DELETE | `/repos/{owner}/{repo}/flags` (+ `/{flag}`) | Repo flags (Forgejo feature) |
| GET/POST | `/repos/{owner}/{repo}/keys` | List / add deploy keys |
| GET/DELETE | `/repos/{owner}/{repo}/keys/{id}` | Get / delete deploy key |
| GET | `/repos/{owner}/{repo}/collaborators` | List collaborators |
| GET/PUT/DELETE | `/repos/{owner}/{repo}/collaborators/{collaborator}` | Check / add / remove collaborator |
| GET | `/repos/{owner}/{repo}/collaborators/{collaborator}/permission` | Collaborator permission |
| GET | `/repos/{owner}/{repo}/teams` | Teams on repo |
| GET/PUT/DELETE | `/repos/{owner}/{repo}/teams/{team}` | Check / add / remove team |
| GET | `/repos/{owner}/{repo}/assignees` | Users assignable to issues |
| GET | `/repos/{owner}/{repo}/reviewers` | Users requestable for review |
| GET | `/repos/{owner}/{repo}/times` | List the repo's tracked times (`user`, `since`, `before`, `page`, `limit`) |
| GET | `/repos/{owner}/{repo}/times/{user}` | ⚠️ deprecated — use `times?user={user}` |
| GET | `/repos/{owner}/{repo}/activities/feeds` | Repo activity feed |
| GET | `/repos/{owner}/{repo}/signing-key.gpg` | Repo signing key |
| GET | `/repos/{owner}/{repo}/issue_config` + `/issue_config/validate` | Issue config (forms) |
| GET | `/repos/{owner}/{repo}/issue_templates` | Issue templates |
| GET | `/repos/{owner}/{repo}/editorconfig/{filepath}` | EditorConfig for a path |
| POST/DELETE | `/repos/{owner}/{repo}/avatar` | Update / delete repo avatar |
| GET/POST | `/repos/{owner}/{repo}/hooks` | List / create webhooks |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/hooks/{id}` | Manage a webhook |
| POST | `/repos/{owner}/{repo}/hooks/{id}/tests` | Test a push webhook |
| GET/POST | `/repos/{owner}/{repo}/hooks/git` | List / create git hooks |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/hooks/git/{id}` | Manage a git hook |
| GET/POST | `/repos/{owner}/{repo}/push_mirrors` | List / add push mirrors |
| GET/DELETE | `/repos/{owner}/{repo}/push_mirrors/{name}` | Get / remove push mirror |
| POST | `/repos/{owner}/{repo}/push_mirrors-sync` | Sync all push mirrors |

## Git data: branches, tags, commits, refs, trees, blobs

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/repos/{owner}/{repo}/branches` | List / create branch (`CreateBranchRepoOption`) |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/branches/{branch}` | Get / edit / delete branch |
| GET/POST | `/repos/{owner}/{repo}/tags` | List / create tag (`CreateTagOption`) |
| GET/DELETE | `/repos/{owner}/{repo}/tags/{tag}` | Get / delete tag |
| GET | `/repos/{owner}/{repo}/commits` | List commits (`sha`, `path`, `stat`, `verification`, `files`, `not`) |
| GET | `/repos/{owner}/{repo}/commits/{ref}/status` | Combined commit status |
| GET | `/repos/{owner}/{repo}/commits/{ref}/statuses` | Commit statuses by ref |
| GET | `/repos/{owner}/{repo}/commits/{sha}/pull` | PR associated with a commit |
| GET | `/repos/{owner}/{repo}/compare/{basehead}` | Compare two refs (`base...head`) |
| GET | `/repos/{owner}/{repo}/git/commits/{sha}` | Single commit |
| GET | `/repos/{owner}/{repo}/git/commits/{sha}.{diffType}` | Commit diff/patch (`diffType` = `diff` or `patch`) |
| GET | `/repos/{owner}/{repo}/git/refs` + `/git/refs/{ref}` | List refs |
| GET | `/repos/{owner}/{repo}/git/trees/{sha}` | Tree (`recursive`, `page`, `per_page`) |
| GET | `/repos/{owner}/{repo}/git/blobs/{sha}` | Blob |
| GET | `/repos/{owner}/{repo}/git/blobs` | Multiple blobs (`sha` query, comma-separated) |
| GET | `/repos/{owner}/{repo}/git/tags/{sha}` | Annotated tag object |
| GET | `/repos/{owner}/{repo}/git/notes/{sha}` | Get commit note |
| POST | `/repos/{owner}/{repo}/git/notes/{sha}` | Set commit note (`NoteOptions`) |
| DELETE | `/repos/{owner}/{repo}/git/notes/{sha}` | Delete commit note |
| GET/POST | `/repos/{owner}/{repo}/statuses/{sha}` | List / create commit status (`CreateStatusOption`) |

Commit status states (`CommitStatusState`): `pending`, `success`, `error`, `failure`,
`warning`, `skipped`.

## Repository contents and files

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/repos/{owner}/{repo}/contents` | Root dir metadata |
| GET | `/repos/{owner}/{repo}/contents/{filepath}` | File content / dir listing (`ref` query) |
| POST | `/repos/{owner}/{repo}/contents/{filepath}` | Create file (`CreateFileOptions`) |
| PUT | `/repos/{owner}/{repo}/contents/{filepath}` | Update file (`UpdateFileOptions`) |
| DELETE | `/repos/{owner}/{repo}/contents/{filepath}` | Delete file (`DeleteFileOptions`) |
| POST | `/repos/{owner}/{repo}/contents` | Modify multiple files in one commit (`ChangeFilesOptions`) |
| GET | `/repos/{owner}/{repo}/raw/{filepath}` | Raw file content |
| GET | `/repos/{owner}/{repo}/media/{filepath}` | File or LFS object (binary-safe) |

File write rules:

- `content` must be **base64-encoded**.
- Update/delete require `sha` (the blob sha from a prior `GET`).
- Optional `branch`, `new_branch`, `message`, `author`/`committer` (`Identity`),
  `signoff`, `dates` (`CommitDateOptions`).
- `ChangeFilesOptions` takes `files[]` of `ChangeFileOperation { operation:
  create|update|delete, path, content (base64), from_path, sha }` for atomic multi-file
  commits.

## Releases

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/repos/{owner}/{repo}/releases` | List / create release (`CreateReleaseOption`) |
| GET | `/repos/{owner}/{repo}/releases/latest` | Latest non-draft, non-prerelease |
| GET | `/repos/{owner}/{repo}/releases/tags/{tag}` | Release by tag |
| DELETE | `/repos/{owner}/{repo}/releases/tags/{tag}` | Delete release by tag |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/releases/{id}` | Manage a release |
| GET/POST | `/repos/{owner}/{repo}/releases/{id}/assets` | List / upload assets |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/releases/{id}/assets/{attachment_id}` | Manage an asset |

`CreateReleaseOption`: `tag_name*`, `target_commitish`, `name`, `body`, `draft`,
`prerelease`, `hide_archive_links`. Release asset upload is a multipart request with a
file attachment named `attachment`.

## Wiki

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/repos/{owner}/{repo}/wiki/pages` | All wiki pages |
| POST | `/repos/{owner}/{repo}/wiki/new` | Create page (`CreateWikiPageOptions`) |
| GET | `/repos/{owner}/{repo}/wiki/page/{pageName}` | Get page |
| PATCH | `/repos/{owner}/{repo}/wiki/page/{pageName}` | Edit page |
| DELETE | `/repos/{owner}/{repo}/wiki/page/{pageName}` | Delete page |
| GET | `/repos/{owner}/{repo}/wiki/revisions/{pageName}` | Page revisions |

## Branch and tag protection

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/repos/{owner}/{repo}/branch_protections` | List / create (`CreateBranchProtectionOption`) |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/branch_protections/{name}` | Manage branch protection |
| GET/POST | `/repos/{owner}/{repo}/tag_protections` | List / create (`CreateTagProtectionOption`) |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/tag_protections/{id}` | Manage tag protection |

## Packages

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/packages/{owner}` | All packages of an owner |
| GET | `/packages/{owner}/{type}/{name}/{version}` | A package version |
| DELETE | `/packages/{owner}/{type}/{name}/{version}` | Delete a package version |
| GET | `/packages/{owner}/{type}/{name}/{version}/files` | Package files |
| POST | `/packages/{owner}/{type}/{name}/-/link/{repo_name}` | Link package to repo |
| POST | `/packages/{owner}/{type}/{name}/-/unlink` | Unlink package from repo |

`{type}` is the package manager type — the spec enum is `alpine`, `cargo`, `chef`,
`composer`, `conan`, `conda`, `container`, `cran`, `debian`, `generic`, `go`, `helm`,
`maven`, `npm`, `nuget`, `pub`, `pypi`, `rpm`, `rubygems`, `swift`, `vagrant`.
`GET /packages/{owner}` takes `type` and `q` filters and paginates with `page`/`limit`.

Uploading/publishing packages is done with the package-manager protocols (e.g. OCI
registry, `npm publish`), not these endpoints — these are for listing and deleting.
There is **no "list versions of one package" endpoint**: to enumerate versions, call
`GET /packages/{owner}?type=<type>&q=<name>` and page through the results manually.

## Related

- Issues, PRs, notifications: [`endpoints-issues-prs.md`](endpoints-issues-prs.md)
- Commit statuses from CI: [`examples.md`](examples.md#create-a-commit-status-eg-from-a-ci-system)
- Models: [`models.md`](models.md)
