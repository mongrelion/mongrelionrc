# Worked examples and tips

> Prefer `fjx` for operations (`fjx pr …`, `fjx issue …`, `fjx run …`). These
> recipes are for the long tail that `fjx api` must reach, and for response
> shapes. Do not hand-roll a call `fjx` already implements.

All examples assume:

```bash
TOKEN=xxxx
BASE="${FORGEJO_URL}/api/v1"
AUTH="Authorization: token $TOKEN"
```

`FORGEJO_URL` is required (instance base URL, no trailing slash, no `/api/v1`);
there is no built-in default.

## Authenticate and inspect yourself

```bash
curl -s -H "$AUTH" "$BASE/user" | python3 -m json.tool
```

## List open issues in a repo

```bash
curl -s -H "$AUTH" \
  "$BASE/repos/owner/repo/issues?state=open&type=issues&limit=50"
```

Response is `Issue[]`; the total is in the `X-Total-Count` header (use `-i` to see it).

## Create an issue

```bash
curl -s -X POST -H "$AUTH" \
  -H "Content-Type: application/json" \
  -d '{"title":"Fix the login bug","body":"Steps to reproduce...","labels":[1,2],"assignees":["alice"]}' \
  "$BASE/repos/owner/repo/issues"
```

Labels are numeric IDs — see the label trap in [Tips and traps](#tips-and-traps).

## Create a pull request

```bash
curl -s -X POST -H "$AUTH" \
  -H "Content-Type: application/json" \
  -d '{"title":"Add feature X","head":"feature-branch","base":"main","body":"Closes #12"}' \
  "$BASE/repos/owner/repo/pulls"
```

## Merge a pull request (squash)

```bash
curl -s -X POST -H "$AUTH" \
  -H "Content-Type: application/json" \
  -d '{"Do":"squash","delete_branch_after_merge":true}' \
  "$BASE/repos/owner/repo/pulls/42/merge"
```

## Create a repository

```bash
curl -s -X POST -H "$AUTH" \
  -H "Content-Type: application/json" \
  -d '{"name":"my-project","description":"Demo","private":true,"auto_init":true,"default_branch":"main","gitignores":"Go","license":"MIT"}' \
  "$BASE/user/repos"
```

## Read a file (decode base64 content)

```bash
curl -s -H "$AUTH" \
  "$BASE/repos/owner/repo/contents/path/to/file.py" | \
  python3 -c "import sys,json,base64; d=json.load(sys.stdin); print(base64.b64decode(d['content']).decode())"
```

## Create/update a file (base64-encode content)

```bash
CONTENT_B64=$(printf 'print("hello")\n' | base64 -w0)

# create (no sha needed)
curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"content\":\"$CONTENT_B64\",\"message\":\"Add hello.py\"}" \
  "$BASE/repos/owner/repo/contents/hello.py"

# update (sha from the GET response required)
SHA=$(curl -s -H "$AUTH" "$BASE/repos/owner/repo/contents/hello.py" | \
  python3 -c "import sys,json;print(json.load(sys.stdin)['sha'])")
curl -s -X PUT -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"content\":\"$CONTENT_B64\",\"message\":\"Update hello.py\",\"sha\":\"$SHA\"}" \
  "$BASE/repos/owner/repo/contents/hello.py"
```

## List branches and create a branch

```bash
curl -s -H "$AUTH" "$BASE/repos/owner/repo/branches"
curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"new_branch_name":"feature-x"}' \
  "$BASE/repos/owner/repo/branches"
```

## Create a release

```bash
curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"tag_name":"v1.2.0","target_commitish":"main","name":"v1.2.0","body":"Release notes","draft":false,"prerelease":false}' \
  "$BASE/repos/owner/repo/releases"
```

## Create a commit status (e.g. from a CI system)

```bash
curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"state":"pending","context":"ci/build","description":"Build running","target_url":"https://ci.example.com/job/123"}' \
  "$BASE/repos/owner/repo/statuses/$COMMIT_SHA"
```

## Manage Actions secrets/variables (repo scope)

```bash
# list secrets (names only)
curl -s -H "$AUTH" "$BASE/repos/owner/repo/actions/secrets"

# set a secret
curl -s -X PUT -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"data":"s3cr3t-value"}' "$BASE/repos/owner/repo/actions/secrets/DEPLOY_TOKEN"

# set a variable
curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"value":"staging"}' "$BASE/repos/owner/repo/actions/variables/ENV"

# dispatch a workflow
curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"ref":"main","inputs":{"deploy":"true"}}' \
  "$BASE/repos/owner/repo/actions/workflows/deploy.yml/dispatches"
```

## List a run's artifacts and download one

```bash
# list artifacts of run 123 — bare JSON array
curl -s -H "$AUTH" \
  "$BASE/repos/owner/repo/actions/runs/123/artifacts" | python3 -m json.tool

# take the first artifact id and download its zip
ARTIFACT_ID=$(curl -s -H "$AUTH" \
  "$BASE/repos/owner/repo/actions/runs/123/artifacts" | \
  python3 -c "import sys,json;print(json.load(sys.stdin)[0]['id'])")
curl -sL -H "$AUTH" -OJ \
  "$BASE/repos/owner/repo/actions/artifacts/$ARTIFACT_ID/zip"
```

`-OJ` saves using the server-supplied filename. The response is a binary zip — never pipe
it through `json.tool`.

## Search

```bash
# repositories
curl -s -H "$AUTH" "$BASE/repos/search?q=api&limit=20"
# users
curl -s -H "$AUTH" "$BASE/users/search?q=alice"
# issues across repos
curl -s -H "$AUTH" "$BASE/repos/issues/search?state=open&assigned=true"
```

## Admin: create a user

```bash
curl -s -X POST -H "Authorization: token $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"username":"carol","email":"carol@example.com","password":"change-me","must_change_password":true,"send_notify":false}' \
  "$BASE/admin/users"
```

## Tips and traps

1. **Token keyword** — the `Authorization` header for tokens is literally
   `token <TOKEN>` (lowercase `token`, then a space). `Bearer` is **not** accepted.
2. **Base64 content** — `content` in file endpoints and `content_base64` in wiki
   endpoints are base64 strings, and file responses return base64 too. Always decode.
3. **`sha` required for updates/deletes** — `UpdateFileOptions` and
   `DeleteFileOptions` require the blob `sha` from the last read, or you get a 409/422.
4. **Labels vs label IDs** — `CreateIssueOption`/`EditIssueOption` take `labels: [1,2]`
   (numeric IDs), not names. Fetch `GET /repos/{owner}/{repo}/labels` first to map
   names→ids. Exception: `PUT .../issues/{index}/labels` (replace, `IssueLabelsOption`)
   accepts *either* IDs or names.
5. **`merge` field is `Do`** — `MergePullRequestOption` uses `Do` (not `method` or
   `merge_method`).
6. **PR vs issue index** — `{index}` is the repo-local issue/PR number, not the global
   `id`.
7. **Pagination defaults are instance-controlled** — check `GET /settings/api`
   (`default_paging_num`, `max_response_items`). Always pass `limit` and read
   `X-Total-Count` rather than assuming the full list is returned.
8. **Use `X-Total-Count`** — most list endpoints return it, but a handful (e.g. issue
   comments for a single issue, labels on an issue, dependencies) return "without
   pagination" responses that omit headers.
9. **State filters** — issue/PR list endpoints accept `state=all` in addition to
   `open`/`closed`.
10. **Deadlines are date-only** — "if using deadline only the date will be taken into
    account, and time of day ignored."
11. **2FA** — Basic auth against a 2FA-enabled account needs the `X-FORGEJO-OTP`
    header; tokens avoid this entirely.
12. **Rates** — the API may be rate-limited per token; on 429, back off and retry.
13. **Object format** — repos can be `sha1` or `sha256` (`object_format_name`); pass
    it on create if you need sha256, otherwise the instance default applies.
14. **Names, not IDs** — `{owner}`/`{repo}` are slugs. Use `/repositories/{id}` or
    `/teams/{id}` only for the few numeric-id endpoints.
15. **Archive types** — `/archive/{archive}` accepts `zip` and `tar.gz` only.
16. **diffType** — for commit/PR diff endpoints, `{diffType}` is `diff` or `patch`.
17. **Check `deprecated` before building** — the spec flags 10 operations as deprecated
    (see [`auth-and-conventions.md`](auth-and-conventions.md#deprecated-operations)).
    The runner `registration-token` endpoints and the `issues/{index}/comments/{id}`
    pair are the easiest to call by accident. Grep the spec for `"deprecated": true`
    and prefer the replacement path.
18. **The Actions automatic token cannot push packages** — `FORGEJO_TOKEN` /
    `${{ secrets.FORGEJO_TOKEN }}` authenticates as the `forgejo-actions` pseudo-user
    with no package write access, so a registry push fails with
    `unauthorized: reqPackageAccess`. This is by design, not a bug
    ([forgejo#6904](https://codeberg.org/forgejo/forgejo/issues/6904)). Use a manually
    created token with `write:package`, or an Authorized Integration, instead.
19. **Reruns have their own endpoints (v17)** — use
    `POST .../actions/runs/{run_id}/rerun` or `POST .../actions/jobs/{job_id}/rerun`;
    do not re-dispatch a workflow to retry the same run.

## Where to get more

- Swagger UI: `$FORGEJO_URL/api/swagger`
- Raw spec: `$FORGEJO_URL/swagger.v1.json`
- Forgejo docs: `https://forgejo.org/docs/latest/`
- The spec is the single source of truth; when in doubt, read it.
