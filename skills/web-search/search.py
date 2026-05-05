#!/usr/bin/env python3
"""Exa search CLI — minimal plain-text output, zero external dependencies."""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request


API_URL = "https://api.exa.ai/search"
DEFAULT_NUM_RESULTS = 3
MAX_DISPLAY_CHARS = 200
VALID_TYPES = ("auto", "fast", "instant", "deep-lite", "deep")


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Search the web using Exa AI",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("query", help="Search query")
    parser.add_argument(
        "--num", type=int, default=DEFAULT_NUM_RESULTS, metavar="N",
        help=f"Number of results (default: {DEFAULT_NUM_RESULTS})",
    )
    parser.add_argument(
        "--type", dest="search_type", default="auto",
        choices=list(VALID_TYPES), metavar="TYPE",
        help="Search type: auto|fast|instant|deep-lite|deep (default: auto)",
    )
    parser.add_argument("--category", default=None, metavar="CAT",
                        help='Category e.g. "news", "research paper", "company"')
    parser.add_argument("--site", default=None, metavar="DOMAIN",
                        help="Restrict to a single domain")
    parser.add_argument("--from", dest="from_date", default=None, metavar="DATE",
                        help="Start published date (ISO 8601)")
    parser.add_argument("--to", dest="to_date", default=None, metavar="DATE",
                        help="End published date (ISO 8601)")
    return parser.parse_args(argv)


def build_payload(args):
    payload = {
        "query": args.query,
        "numResults": args.num,
        "type": args.search_type,
        "contents": {
            "highlights": True,
            "resultHighlightsLimit": 3,
            "highlightsOptions": {
                "maxCharacters": 500,
            },
        },
    }

    if args.category:
        payload["category"] = args.category

    if args.site:
        payload["includeDomains"] = [args.site]

    if args.from_date:
        payload["startPublishedDate"] = args.from_date

    if args.to_date:
        payload["endPublishedDate"] = args.to_date

    return json.dumps(payload).encode("utf-8")


def clean_highlight(text):
    """Strip formatting artifacts from highlight text."""
    if not text:
        return ""
    # Remove markdown code fences (open and close)
    text = re.sub(r'```(?:\w*)?\s*|```', '', text)
    # Remove inline backtick delimiters but keep content
    text = re.sub(r'`([^`]*)`', r'\1', text)
    # Remove markdown headers (# symbols with optional space)
    text = re.sub(r'^#{1,6}\s*', '', text)
    # Remove bold/italic markers
    text = re.sub(r'\*+', '', text)
    text = re.sub(r'_+', '', text)
    # Remove excessive arrow characters and list markers from copy-paste
    text = re.sub(r'[›│]', ' ', text)
    # Remove isolated artifacts from Exa truncation
    text = re.sub(r'\[\.\.\.\]', '', text)
    # Remove common copy-paste noise
    text = re.sub(r'\bcopy\b', '', text, flags=re.IGNORECASE)
    # Collapse multiple consecutive dots to ellipsis
    text = re.sub(r'\.{3,}', '…', text)
    # Clean up HTML-like entities that leaked through
    text = text.replace('&#39;', "'").replace('&quot;', '"')
    # Remove zero-width/whitespace-only artifacts
    text = re.sub(r'¶', '', text)
    # Collapse multiple whitespace into single space
    text = re.sub(r'\s+', ' ', text)
    return text.strip()


def truncate(text, max_chars=MAX_DISPLAY_CHARS):
    """Truncate text to max_chars and append ellipsis if needed."""
    text = clean_highlight(text)
    if len(text) > max_chars:
        return text[:max_chars - 1].rstrip() + '…'
    return text


def format_result(index, result):
    title = result.get("title", "Untitled")
    url = result.get("url", "")
    published_date = result.get("publishedDate", "")

    # Clean up date display
    if published_date:
        published_date = published_date[:10]  # YYYY-MM-DD only

    # Collect all highlight excerpts, clean and cap them
    highlights = result.get("highlights", [])
    excerpts = []
    for h in highlights:
        if isinstance(h, str) and h.strip():
            excerpt = truncate(h)
            if excerpt:
                excerpts.append(excerpt)
        elif isinstance(h, dict):
            excerpt = truncate(h.get("highlight", ""))
            if excerpt:
                excerpts.append(excerpt)

    lines = [
        f"[{index}] {title}",
        f"    {url}",
    ]
    if published_date:
        lines.append(f"    {published_date}")
    for excerpt in excerpts:
        lines.append(f"    > {excerpt}")

    return "\n".join(lines)


def search(args):
    api_key = os.environ.get("EXA_API_KEY")
    if not api_key:
        print(
            "Error: EXA_API_KEY environment variable is not set.\n"
            "Export it first: export EXA_API_KEY='your-key-here'",
            file=sys.stderr,
        )
        sys.exit(1)

    payload = build_payload(args)

    req = urllib.request.Request(
        API_URL,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "x-api-key": api_key,
            "User-Agent": "exa-search-cli/1.0",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        _handle_http_error(e)
        return
    except urllib.error.URLError as e:
        print(f"Error: Could not reach Exa API — {e.reason}", file=sys.stderr)
        sys.exit(1)

    results = data.get("results", [])
    if not results:
        print("(no results found)")
        return

    output_lines = []
    for i, result in enumerate(results, start=1):
        output_lines.append(format_result(i, result))

    print("\n\n".join(output_lines))


def _handle_http_error(e):
    status = e.code
    body = ""
    try:
        body = json.loads(e.read().decode("utf-8"))
    except Exception:
        pass

    messages = {
        400: "Bad request — check your parameters.\n" + _error_body(body),
        401: "Unauthorized — EXA_API_KEY is invalid.\nCheck the key at https://console.exa.ai/",
        402: "Payment required — no credits remaining on your Exa account.",
        429: "Rate limit exceeded. Wait a moment and try again.",
    }

    if status in messages:
        print(f"Error (HTTP {status}): {messages[status]}", file=sys.stderr)
    elif 500 <= status < 600:
        print(
            f"Error (HTTP {status}): Exa API server error. Try again later.\n"
            + _error_body(body),
            file=sys.stderr,
        )
    else:
        print(f"Error (HTTP {status}): {e.reason}", file=sys.stderr)
    sys.exit(1)


def _error_body(body):
    if isinstance(body, dict):
        detail = body.get("detail") or body.get("message", "")
        if detail:
            return f"  Server says: {detail}"
    return ""


if __name__ == "__main__":
    search(parse_args())
