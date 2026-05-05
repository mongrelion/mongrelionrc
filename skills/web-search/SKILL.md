---
name: web-search
description: |
  Search the web using Exa AI — a neural search engine that understands context.
  Use this skill whenever you need to search the web for information -- looking up documentation, researching error messages, finding API references, checking
  current facts, comparing libraries, or answering questions that require up-to-date information.
  Trigger this proactively whenever a task would benefit from a web search, even if the user didn't explicitly ask you to search.
license: MIT
---

# web-search -- Web search via Exa AI

Search the web using [Exa AI](https://exa.ai), a neural search engine that returns relevant results with page highlights. Results are clean, minimal plain text — no noise fields.

## One-time Setup

Export your API key in your shell profile (`~/.bashrc`, `~/.zshrc`, etc.):

```bash
export EXA_API_KEY='your-exa-api-key-here'
```

Obtain a key at [https://console.exa.ai/](https://console.exa.ai/). Free tier includes 1,000 searches/month.

## Basic Usage

```bash
python3 ~/.agents/skills/web-search/search.py "your search query"
```

Example:

```bash
python3 ~/.agents/skills/web-search/search.py "best practices for API security in 2025"
```

Output is minimal plain text:

```
[1] API Security Best Practices | Example Blog
    https://example.com/blog/api-security-2025
    2025-03-10
    > Implement mutual TLS authentication for all service-to-service communication...

[2] OWASP API Security Guidelines
    https://owasp.org/api-security
    2024-11-15
    > Focus on identifying and protecting your attack surface...
```

### Available Flags

| Flag | Description | Example |
|------|-------------|---------|
| `--num N` | Number of results (default: 5) | `--num 10` |
| `--type TYPE` | Search type (default: `auto`) | `--type fast` |
| `--category CAT` | Result category | `--category "news"` |
| `--site DOMAIN` | Restrict to one domain | `--site arxiv.org` |
| `--from DATE` | Start published date (ISO 8601) | `--from 2025-01-01` |
| `--to DATE` | End published date (ISO 8601) | `--to 2025-06-01` |

#### Examples with flags

Limit to 3 results:

```bash
python3 ~/.agents/skills/web-search/search.py --num 3 "Rust error handling"
```

Research paper category:

```bash
python3 ~/.agents/skills/web-search/search.py --category "research paper" "transformer attention mechanisms"
```

News only, last month:

```bash
python3 ~/.agents/skills/web-search/search.py --category "news" --from 2025-03-01 --to 2025-04-01 "AI regulation"
```

Restrict to a specific domain:

```bash
python3 ~/.agents/skills/web-search/search.py --site github.com "Rust async patterns"
```

Combine flags:

```bash
python3 ~/.agents/skills/web-search/search.py --num 5 --type fast --site arxiv.org --category "research paper" "graph neural networks 2025"
```

### Search Type Guidance

| Type | When to Use | Speed |
|------|-------------|-------|
| `auto` / `fast` | **Default for most lookups** — web pages, documentation, general questions | Fast (1–3s) |
| `instant` | Quick factual answers from structured content | Fastest (~1s) |
| `deep-lite` | When highlights don't give enough context — use for deeper understanding | Medium (3–7s) |
| `deep` | Complex research questions only — full page text extraction | Slow (4–15s, uses more credits) |

**Default:** always start with `auto` or `fast`. Escalate to `deep-lite` only when the highlights snippet doesn't answer the question. Reserve `deep` for genuinely complex multi-source research — it is slow and expensive.

### Token Efficiency Note

`highlights` (the default content type) returns relevant excerpts from each page, not full text. This is the token-efficient default and is sufficient for most tasks:

- Use only `--type deep-lite` or `deep` when highlights don't answer the question
- Each result with `deep` can return 50–100× more tokens than with `highlights`
- When in doubt, start small and escalate if needed

## Troubleshooting

| Problem | Cause | Fix |
|---------|-------|-----|
| `EXA_API_KEY environment variable is not set` | Key not exported in current shell | Run `export EXA_API_KEY='your-key'` or add to your shell profile |
| `HTTP 401: Unauthorized` | Invalid or expired API key | Check your key at [https://console.exa.ai/](https://console.exa.ai/) and regenerate if needed |
| `HTTP 402: Payment required` | No credits remaining on your account | Upgrade your Exa plan at https://exa.ai/pricing |
| `HTTP 429: Rate limit exceeded` | Too many requests in a short time | Wait ~60 seconds and retry; batch searches sparingly |
| `HTTP 400: Bad request` | Invalid parameters (e.g. unsupported type) | Check the flag values; supported types: auto, fast, instant, deep-lite, deep |
| Generic server error | Exa API downtime or internal error | Retry after a few seconds; check https://status.exa.ai/ |
| `(no results found)` | Query too specific or no matching content in index | Broaden the query; remove date constraints or categories |

## Error Messages

The script outputs clear, actionable messages to stderr and exits with code 1 on any error:

- **Missing key:** `Error: EXA_API_KEY environment variable is not set. Export it first: export EXA_API_KEY='your-key-here'`
- **Bad auth:** `Error (HTTP 401): Unauthorized — EXA_API_KEY is invalid.`
- **No credits:** `Error (HTTP 402): Payment required — no credits remaining on your Exa account.`
- **Rate limited:** `Error (HTTP 429): Rate limit exceeded. Wait a moment and try again.`
- **Bad params:** `Error (HTTP 400): Bad request — check your parameters.`
- **Server error:** `Error (HTTP 5xx): Exa API server error. Try again later.`
