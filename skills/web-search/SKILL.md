---
name: web-search
description: |
  Search the web using a self-hosted SearXNG metasearch instance — a privacy-respecting engine that aggregates results from multiple
  sources (including Exa and DuckDuckGo). The endpoint comes from `$SEARXNG_URL` (or `$SEARXNG_ENDPOINT`); no API key is
  required, but the environment variable must be set or every run fails.
  Use this skill whenever you need to search the web for information -- looking up documentation, researching error messages, finding API references, checking
  current facts, comparing libraries, or answering questions that require up-to-date information.
  Trigger this proactively whenever a task would benefit from a web search, even if the user didn't explicitly ask you to search.
license: MIT
---

# web-search -- Web search via SearXNG

Search the web using a self-hosted [SearXNG](https://docs.searxng.org/) instance. SearXNG
is a metasearch engine that aggregates results from multiple upstream engines without
tracking users. **No API key is required, but the endpoint is not built in:** the script
reads `SEARXNG_URL` (or `SEARXNG_ENDPOINT`) from the environment and exits with an error
if neither that nor `--endpoint` is provided.

## Basic Usage

```bash
python3 ~/.agents/skills/web-search/search.py "your search query"
```

Example:

```bash
python3 ~/.agents/skills/web-search/search.py "best practices for API security"
```

Output is minimal plain text:

```
[1] API Security Best Practices | Example Blog
    https://example.com/blog/api-security-2025
    2025-03-10
    > Implement mutual TLS authentication for all service-to-service communication…

[2] OWASP API Security Guidelines
    https://owasp.org/api-security
    2024-11-15
    > Focus on identifying and protecting your attack surface…
```

## Configuration

An endpoint is **required**. Set it once in your shell profile (or wherever the agent
environment is defined):

```bash
export SEARXNG_URL='https://searxng.example.org'   # SEARXNG_ENDPOINT also works
```

Or pass it per run:

```bash
python3 ~/.agents/skills/web-search/search.py --endpoint https://searxng.example.org "query"
```

Precedence: `--endpoint` > `$SEARXNG_URL` / `$SEARXNG_ENDPOINT`. There is no built-in
default — with no flag and no environment variable the script exits with code 2 and
prints a configuration error.

### Available Flags

| Flag | Description | Example |
|------|-------------|---------|
| `--num N` | Max results to show (default: 5) | `--num 10` |
| `--category CAT` | Categories, comma-separated | `--category "general,news"` |
| `--engine ENGINE` | Restrict to engines, comma-separated | `--engine exaapi` |
| `--language LANG` | Language code | `--language en` |
| `--site DOMAIN` | Restrict to one domain (adds a `site:` operator) | `--site arxiv.org` |
| `--from DATE` | Start published date (ISO 8601) | `--from 2025-01-01` |
| `--to DATE` | End published date (ISO 8601) | `--to 2025-06-01` |
| `--time-range R` | Native window: `day`, `month`, or `year` | `--time-range month` |
| `--safesearch N` | 0 off, 1 moderate, 2 strict | `--safesearch 1` |
| `--endpoint URL` | Override the SearXNG base URL (otherwise `$SEARXNG_URL`) | `--endpoint https://...` |

#### Examples with flags

Limit to 3 results:

```bash
python3 ~/.agents/skills/web-search/search.py --num 3 "Rust error handling"
```

Restrict to a specific domain:

```bash
python3 ~/.agents/skills/web-search/search.py --site github.com "Rust async patterns"
```

Only recent results:

```bash
python3 ~/.agents/skills/web-search/search.py --time-range month "AI regulation"
```

Exact published-date window (filtered client-side on each result's date):

```bash
python3 ~/.agents/skills/web-search/search.py --from 2025-03-01 --to 2025-04-01 "AI regulation"
```

Combine flags:

```bash
python3 ~/.agents/skills/web-search/search.py --num 5 --category general --language en --site arxiv.org "graph neural networks"
```

## Engine & Category Guidance

The instance is configured with a small set of upstream engines, all in the `general`
and `web` categories:

| Engine | Shortcut | Notes |
|--------|----------|-------|
| `exaapi` | `exa` | Neural/keyword search. Used by default; most reliable. |
| `duckduckgo` | `ddg` | Frequently returns `CAPTCHA` and then contributes no results. |

- **Default (no `--engine`)** queries all enabled engines and is usually best.
- Use `--engine exaapi` to force the reliable engine when DuckDuckGo is captcha-blocked.
- **`--time-range` / `--from` / `--to` are incompatible with some engines** (notably
  `exaapi`, which does not support time windows). Combining them can return **zero
  results** even though the query is valid. If you get nothing, drop the date filter or
  drop `--engine`.
- `--category` accepts the instance's categories: `general`, `web`.

## Date Filtering

SearXNG's native `time_range` only supports `day`, `month`, and `year`. The `--from` /
`--to` flags are therefore handled as follows:

1. `--from` is translated to the smallest native `--time-range` that covers it, to bias
   the upstream query toward recent results.
2. The exact `[--from, --to]` window is then enforced client-side using each result's
   `publishedDate`. Results with no date are kept (many pages don't expose one).

Use `--time-range` directly when you just want "recent" results.

## Token Efficiency Note

SearXNG returns a short `content` snippet per result, not full page text. This is the
token-efficient default and is sufficient for most tasks:

- Keep `--num` small (5 or fewer) unless you genuinely need more coverage
- Prefer several targeted queries over one broad query with many results

## Troubleshooting

| Problem | Cause | Fix |
|---------|-------|-----|
| `Error: Could not reach SearXNG at ...` | Instance down, DNS, or network problem | Retry; verify the instance is reachable |
| `Error (HTTP 403): Forbidden — the JSON API is disabled` | `json` missing from `search.formats` in the instance's `settings.yml` | Add `json` to `search.formats` and redeploy the instance |
| `Error (HTTP 404): Not found` | Endpoint points at a path instead of the base URL | Use the base URL only (the script appends `/search`) |
| `Error (HTTP 429): Rate limit exceeded` | Too many requests in a short time | Wait and retry; batch searches sparingly |
| `Error: ... did not return JSON` | Endpoint is not a SearXNG JSON API | Check `--endpoint`; confirm JSON format is enabled |
| `(no results found — upstream engines failed: ...)` | An engine returned `CAPTCHA`, `timeout`, etc. | Retry; drop `--engine` to let other engines answer, or broaden the query |
| `(no results found)` | Query too specific, or filters exclude everything | Broaden the query; remove `--site`, `--category`, `--from`/`--to`, `--time-range` |
| Zero results with `--engine` + a date filter | Engine does not support `time_range` | Drop the date filter or drop `--engine` |

## Error Messages

The script outputs clear, actionable messages to stderr and exits with code 1 on any error
(and code 2 when the endpoint is not configured):

- **No endpoint:** `Error: no SearXNG endpoint configured. Set SEARXNG_URL (or SEARXNG_ENDPOINT), or pass --endpoint URL.`
- **Unreachable:** `Error: Could not reach SearXNG at <endpoint> — <reason>`
- **Bad request:** `Error (HTTP 400): Bad request — check your parameters.`
- **Unauthorized:** `Error (HTTP 401): Unauthorized — the SearXNG instance requires authentication.`
- **JSON disabled:** `Error (HTTP 403): Forbidden — the JSON API is disabled.`
- **Not found:** `Error (HTTP 404): Not found — is <endpoint> a SearXNG base URL (without a trailing /search)?`
- **Rate limited:** `Error (HTTP 429): Rate limit exceeded. Wait a moment and try again.`
- **Server error:** `Error (HTTP 5xx): SearXNG server error. Try again later.`
- **No results:** `(no results found)` — or with upstream diagnostics when engines fail.
