# API endpoints: issues, labels, milestones, pull requests, notifications

> Prefer `fjx` for operations (`fjx pr …`, `fjx issue …`, `fjx run …`). These
> recipes are for the long tail that `fjx api` must reach, and for response
> shapes. Do not hand-roll a call `fjx` already implements.

All paths are relative to `/api/v1`. Auth is normally
`Authorization: token $TOKEN`; see [`auth-and-conventions.md`](auth-and-conventions.md).

## Issues, labels, milestones

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/repos/issues/search` | Cross-repo issue search |
| GET | `/repos/{owner}/{repo}/issues` | List issues (rich filters: `state`, `labels`, `milestones`, `q`, `type`, `since`, `before`, `created_by`, `assigned_by`, `mentioned_by`, `sort`) |
| POST | `/repos/{owner}/{repo}/issues` | Create issue (`CreateIssueOption`) |
| GET | `/repos/{owner}/{repo}/issues/pinned` | Pinned issues |
| GET | `/repos/{owner}/{repo}/issues/{index}` | Get issue |
| PATCH | `/repos/{owner}/{repo}/issues/{index}` | Edit issue (`EditIssueOption`) |
| DELETE | `/repos/{owner}/{repo}/issues/{index}` | Delete issue |
| POST | `/repos/{owner}/{repo}/issues/{index}/deadline` | Set/clear deadline (`EditDeadlineOption`) |
| PUT | `/repos/{owner}/{repo}/issues/{index}/lock` | Lock an issue (v17) |
| DELETE | `/repos/{owner}/{repo}/issues/{index}/lock` | Unlock an issue (v17) |
| GET/POST | `/repos/{owner}/{repo}/issues/{index}/comments` | List / add comment |
| GET/DELETE | `/repos/{owner}/{repo}/issues/comments/{id}` | Get / delete comment (numeric comment id) |
| PATCH | `/repos/{owner}/{repo}/issues/comments/{id}` | Edit comment (`EditIssueCommentOption`) |
| PATCH/DELETE | `/repos/{owner}/{repo}/issues/{index}/comments/{id}` | ⚠️ deprecated — use `/issues/comments/{id}` above |
| GET/POST/DELETE | `/repos/{owner}/{repo}/issues/comments/{id}/reactions` | List / add / remove reactions on a comment (`EditReactionOption` for POST/DELETE) |
| GET | `/repos/{owner}/{repo}/issues/comments` | All comments in repo |
| GET | `/repos/{owner}/{repo}/issues/{index}/timeline` | Issue timeline |
| GET/POST | `/repos/{owner}/{repo}/issues/{index}/labels` | List / add labels |
| PUT | `/repos/{owner}/{repo}/issues/{index}/labels` | Replace labels (`IssueLabelsOption`) |
| DELETE | `/repos/{owner}/{repo}/issues/{index}/labels` | Remove all labels |
| DELETE | `/repos/{owner}/{repo}/issues/{index}/labels/{identifier}` | Remove one label |
| GET/POST | `/repos/{owner}/{repo}/issues/{index}/reactions` | List / add reactions |
| DELETE | `/repos/{owner}/{repo}/issues/{index}/reactions` | Remove a reaction (`EditReactionOption`) |
| POST/DELETE | `/repos/{owner}/{repo}/issues/{index}/pin` | Pin / unpin |
| PATCH | `/repos/{owner}/{repo}/issues/{index}/pin/{position}` | Move pin position |
| GET | `/repos/{owner}/{repo}/new_pin_allowed` | Whether new issue pins are allowed |
| GET | `/repos/{owner}/{repo}/issues/{index}/blocks` | Issues blocked by this issue |
| POST/DELETE | `/repos/{owner}/{repo}/issues/{index}/blocks` | Block / unblock an issue |
| GET/POST/DELETE | `/repos/{owner}/{repo}/issues/{index}/dependencies` | Issue dependencies |
| GET/POST | `/repos/{owner}/{repo}/issues/{index}/times` | List / add tracked time (`AddTimeOption`) |
| DELETE | `/repos/{owner}/{repo}/issues/{index}/times` | Reset tracked time |
| DELETE | `/repos/{owner}/{repo}/issues/{index}/times/{id}` | Delete tracked time |
| POST | `/repos/{owner}/{repo}/issues/{index}/stopwatch/start` | Start stopwatch |
| POST | `/repos/{owner}/{repo}/issues/{index}/stopwatch/stop` | Stop stopwatch |
| DELETE | `/repos/{owner}/{repo}/issues/{index}/stopwatch/delete` | Delete stopwatch |
| GET | `/repos/{owner}/{repo}/issues/{index}/subscriptions` | Subscribers |
| GET | `/repos/{owner}/{repo}/issues/{index}/subscriptions/check` | Check own subscription |
| PUT/DELETE | `/repos/{owner}/{repo}/issues/{index}/subscriptions/{user}` | (Un)subscribe user |
| GET/POST | `/repos/{owner}/{repo}/labels` | List / create labels (`CreateLabelOption`) |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/labels/{id}` | Manage a label |
| GET/POST | `/repos/{owner}/{repo}/milestones` | List / create milestones |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/milestones/{id}` | Manage a milestone |
| GET/POST | `/repos/{owner}/{repo}/issues/comments/{id}/assets` | Issue comment attachments |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/issues/comments/{id}/assets/{attachment_id}` | Manage attachment |
| GET/POST | `/repos/{owner}/{repo}/issues/{index}/assets` | Issue attachments |
| GET/PATCH/DELETE | `/repos/{owner}/{repo}/issues/{index}/assets/{attachment_id}` | Manage attachment |

Issue/PR state (`StateType`): `open`, `closed` (list filters also accept `all`).
`CreateIssueOption` fields: `title*`, `body`, `assignees[]`, `labels[]` (label IDs),
`milestone` (id), `closed`, `due_date`, `ref`.

> Labels in create/edit bodies are **numeric IDs**, not names. Fetch
> `GET /repos/{owner}/{repo}/labels` first. Exception: `PUT
> .../issues/{index}/labels` (`IssueLabelsOption`) accepts either IDs or names.

## Pull requests and reviews

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/repos/{owner}/{repo}/pulls` | List / create PR (`CreatePullRequestOption`) |
| GET | `/repos/{owner}/{repo}/pulls/pinned` | Pinned PRs |
| GET | `/repos/{owner}/{repo}/pulls/{index}` | Get PR |
| PATCH | `/repos/{owner}/{repo}/pulls/{index}` | Edit PR (`EditPullRequestOption`) |
| GET | `/repos/{owner}/{repo}/pulls/{base}/{head}` | Get PR by base+head branch |
| GET | `/repos/{owner}/{repo}/pulls/{index}.{diffType}` | PR diff/patch |
| GET | `/repos/{owner}/{repo}/pulls/{index}/commits` | PR commits |
| GET | `/repos/{owner}/{repo}/pulls/{index}/files` | Changed files |
| POST | `/repos/{owner}/{repo}/pulls/{index}/merge` | Merge PR (`MergePullRequestOption`) |
| GET | `/repos/{owner}/{repo}/pulls/{index}/merge` | Check merged status |
| DELETE | `/repos/{owner}/{repo}/pulls/{index}/merge` | Cancel scheduled auto-merge |
| POST | `/repos/{owner}/{repo}/pulls/{index}/update` | Merge base into head |
| GET/POST | `/repos/{owner}/{repo}/pulls/{index}/requested_reviewers` | Review requests |
| DELETE | `/repos/{owner}/{repo}/pulls/{index}/requested_reviewers` | Cancel review requests |
| GET/POST | `/repos/{owner}/{repo}/pulls/{index}/reviews` | List / create review |
| GET/POST/DELETE | `/repos/{owner}/{repo}/pulls/{index}/reviews/{id}` | Get / submit / delete review |
| POST | `/repos/{owner}/{repo}/pulls/{index}/reviews/{id}/dismissals` | Dismiss review |
| POST | `/repos/{owner}/{repo}/pulls/{index}/reviews/{id}/undismissals` | Undismiss review |
| GET/POST | `/repos/{owner}/{repo}/pulls/{index}/reviews/{id}/comments` | Review comments |
| GET/DELETE | `/repos/{owner}/{repo}/pulls/{index}/reviews/{id}/comments/{comment}` | Manage a review comment |

`MergePullRequestOption` field is `Do` (capital D) with values: `merge`, `rebase`,
`rebase-merge`, `squash`, `fast-forward-only`, `manually-merged`. Also
`MergeTitleField`, `MergeMessageField`, `force_merge`, `delete_branch_after_merge`,
`merge_when_checks_succeed`, `head_commit_id`.

`CreatePullReviewOptions`: `body`, `commit_id`, `comments[]` (inline
`CreatePullReviewComment`), and `event` (`ReviewStateType`).

`ReviewStateType` values are **uppercase**, not the GitHub spellings: `APPROVED`,
`PENDING`, `COMMENT`, `REQUEST_CHANGES`, `REQUEST_REVIEW` (empty string = unknown).

## Notifications

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/notifications` | Notification threads (`status-types`, `subject-type`, `since`, `before`, `state`, `unread`, `pinned`, `all`) |
| PUT | `/notifications` | Mark threads read/pinned/unread (body `NotificationThread` subset) |
| GET | `/notifications/new` | Unread notification count (`NotificationCount`) |
| GET | `/notifications/threads/{id}` | Thread by id |
| PATCH | `/notifications/threads/{id}` | Mark thread read/pinned/unread |
| GET | `/repos/{owner}/{repo}/notifications` | Repo notification threads |
| PUT | `/repos/{owner}/{repo}/notifications` | Mark repo threads read/pinned/unread |

`NotificationThread`: `id`, `pinned`, `unread`, `updated_at`, `url`, `repository`,
`subject` (`NotificationSubject`: `title`, `type`, `state`, `url`, `html_url`,
`latest_comment_url`).

## Related

- Repos and commit statuses: [`endpoints-repos.md`](endpoints-repos.md)
- Users, orgs, activity feeds: [`endpoints-users-orgs.md`](endpoints-users-orgs.md)
- Models: [`models.md`](models.md)
- curl examples: [`examples.md`](examples.md)
