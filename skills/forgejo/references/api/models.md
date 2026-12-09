# Key data models

> Prefer `fjx` for operations (`fjx pr …`, `fjx issue …`, `fjx run …`). These
> recipes are for the long tail that `fjx api` must reach, and for response
> shapes. Do not hand-roll a call `fjx` already implements.

Field types: `*` = required on create. Arrays/objects noted. Only the most useful fields
are listed; see the raw spec for the full set.

## Repository

`id`, `name`, `full_name`, `owner` (User), `description`, `private`, `fork`,
`template`, `mirror`, `empty`, `archived`, `default_branch`, `size`, `html_url`,
`ssh_url`, `clone_url`, `website`, `topics[]`, `default_merge_style`,
`allow_merge_commits`/`allow_rebase`/`allow_squash_merge`,
`allow_fast_forward_only_merge`, `default_delete_branch_after_merge`,
`has_issues`/`has_pull_requests`/`has_wiki`/`has_actions`/`has_packages`/`has_releases`/`has_projects`,
`open_issues_count`, `open_pr_counter`, `stars_count`, `forks_count`, `watchers_count`,
`language`, `object_format_name` (`sha1`|`sha256`), `permissions` (Permission),
`parent` (Repository), `created_at`, `updated_at`, `archived_at`, `mirror_interval`.

## User

`id`, `login` (username), `login_name`, `full_name`, `email`, `avatar_url`,
`html_url`, `description`, `website`, `location`, `pronouns`, `language`, `visibility`
(`public`|`limited`|`private`), `is_admin`, `active`, `restricted`, `prohibit_login`,
`last_login`, `created`, `source_id`, `followers_count`, `following_count`,
`starred_repos_count`.

## Issue

`id`, `number` (index), `title`, `body`, `state` (`open`|`closed`), `user`,
`assignee`, `assignees[]`, `labels[]`, `milestone`, `comments` (count), `due_date`,
`is_locked`, `pin_order`, `ref`, `repository` (RepositoryMeta), `pull_request`
(PullRequestMeta — present when the issue is a PR), `created_at`, `updated_at`,
`closed_at`, `html_url`, `url`.

## PullRequest

`id`, `number` (index), `title`, `body`, `state`, `draft`, `mergeable`, `merged`,
`merged_at`, `merged_by`, `merge_commit_sha`, `merge_base`, `user`, `assignee`,
`assignees[]`, `labels[]`, `milestone`, `base`/`head` (PRBranchInfo), `additions`,
`deletions`, `changed_files`, `comments`, `review_comments`, `requested_reviewers[]`,
`requested_reviewers_teams[]`, `diff_url`, `patch_url`, `html_url`, `url`,
`due_date`, `is_locked`, `pin_order`, `flow`, `created_at`, `updated_at`,
`closed_at`.

## Organization

`id`, `name`, `username` (deprecated), `full_name`, `description`, `website`,
`location`, `email`, `visibility`, `avatar_url`, `repo_admin_change_team_access`,
`created` (added in v16).

## Team

`id`, `name`, `description`, `organization`, `permission`
(`none`|`read`|`write`|`admin`|`owner`), `units[]`, `units_map`,
`can_create_org_repo`, `includes_all_repositories`.

## Label

`id`, `name`, `color` (hex, no `#`), `description`, `exclusive`, `is_archived`, `url`.

## Milestone

`id`, `title`, `description`, `state`, `due_on`, `open_issues`, `closed_issues`,
`created_at`, `updated_at`, `closed_at`.

## Release

`id`, `tag_name`, `target_commitish`, `name`, `body`, `draft`, `prerelease`,
`hide_archive_links`, `author`, `assets[]` (Attachment), `tarball_url`,
`zipball_url`, `upload_url`, `html_url`, `published_at`, `created_at`.

## Commit

`sha`, `commit` (RepoCommit: `author`, `committer`, `message`, `tree`), `author`/`committer`
(User), `parents[]` (CommitMeta), `stats` (CommitStats), `files[]`
(CommitAffectedFiles), `created`, `html_url`, `url`.

## Branch

`name`, `commit` (PayloadCommit), `protected`, `effective_branch_protection_name`,
`required_approvals`, `enable_status_check`, `status_check_contexts[]`,
`user_can_push`, `user_can_merge`.

## ContentsResponse (file/dir entry)

`name`, `path`, `sha`, `size`, `type` (`file`|`dir`|`symlink`|`submodule`), `content`
(base64 when file), `encoding` (`base64`), `download_url`, `html_url`, `git_url`,
`last_commit_sha`, `target` (symlink target), `submodule_git_url`.

## Hook (webhook)

`id`, `type` (see webhook types below), `url`, `config` (object), `metadata`,
`events[]`, `active`, `branch_filter`, `authorization_header`, `content_type`,
`created_at`, `updated_at`.

Webhook types (`CreateHookOption.type`): `forgejo`, `dingtalk`, `discord`, `gitea`,
`gogs`, `msteams`, `slack`, `telegram`, `feishu`, `wechatwork`, `packagist`. The
`config` object (`CreateHookOptionConfig`) holds `url` and `content_type`
(`json`|`form`).

## ActionRun

`id`, `index_in_repo`, `title`, `status`, `event`, `trigger_event`, `trigger_user`,
`commit_sha`, `prettyref`, `workflow_id`, `duration`, `created`, `started`,
`stopped`, `updated`, `html_url`, `repository`, `need_approval`, `approved_by`,
`is_fork_pull_request`, `is_ref_deleted`, `event_payload`, `ScheduleID`.

## ActionRunner

`id`, `uuid`, `name`, `description`, `labels[]`, `version`, `status`
(`offline`|`idle`|`active`), `ephemeral`, `owner_id`, `repo_id`.

## ActionArtifact (v16)

`id` (int64), `name`, `size_in_bytes` (int64), `created_at`, `updated_at`,
`expires_at` (date-time), `expired` (bool), `run_id` (int64 — the run that produced it),
`archive_download_url` (the zip download URL). Note the spec's names: `size_in_bytes`,
`run_id`, `archive_download_url` — not `size`, `workflow_run`, or `url`.

## Quota models

- `QuotaGroup { name, rules[]: QuotaRuleInfo }`
- `QuotaRuleInfo { name, limit (int64), subjects[] }`
- `QuotaUsed { size: QuotaUsedSize }` where `QuotaUsedSize { git, repos, assets }` and
  `QuotaUsedSizeAssets { artifacts (int64), attachments: QuotaUsedSizeAssetsAttachments
  { issues, releases }, packages: QuotaUsedSizeAssetsPackages { all } }`
- `QuotaUsedArtifact { name, size (int64, compressed), html_url }` — list type
  `QuotaUsedArtifactList`; returned by `/quota/artifacts` at every quota scope.
- `QuotaUsedPackage { name, type, version, size (int64), html_url }` (`QuotaUsedPackageList`)
- `QuotaUsedAttachment { name, size (int64), api_url, contained_in { api_url, html_url } }`
  (`QuotaUsedAttachmentList`)

## Common enums

- `StateType`: `open` | `closed` (filters: `all`)
- `CommitStatusState`: `pending` | `success` | `error` | `failure` | `warning` |
  `skipped` (lowest priority)
- `MergePullRequestOption.Do`: `merge` | `rebase` | `rebase-merge` | `squash` |
  `fast-forward-only` | `manually-merged`
- `CreateRepoOption.trust_model`: `default` | `collaborator` | `committer` |
  `collaboratorcommitter`; `object_format_name`: `sha1` | `sha256`
- `MigrateRepoOptions.service`: `git` | `github` | `gitea` | `gitlab` | `gogs` |
  `onedev` | `gitbucket` | `codebase` | `forgejo` | `pagure`
- `CreateOrgOption.visibility`: `public` | `limited` | `private`
- `Team.permission`: `none` | `read` | `write` | `admin` | `owner`
- `ReviewStateType` (PR reviews — **uppercase**, not the GitHub spellings):
  `APPROVED` | `PENDING` | `COMMENT` | `REQUEST_CHANGES` | `REQUEST_REVIEW` (empty
  string = unknown)

## Related

- Endpoint tables: [`endpoints-repos.md`](endpoints-repos.md),
  [`endpoints-issues-prs.md`](endpoints-issues-prs.md),
  [`endpoints-users-orgs.md`](endpoints-users-orgs.md),
  [`endpoints-actions-admin.md`](endpoints-actions-admin.md)
- Tips and traps: [`examples.md`](examples.md#tips-and-traps)
