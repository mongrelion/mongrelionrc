#!/usr/bin/env python3
"""SearXNG search CLI — minimal plain-text output, zero external dependencies."""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone


DEFAULT_NUM_RESULTS = 5
MAX_DISPLAY_CHARS = 200
VALID_TIME_RANGES = ("day", "month", "year")


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Search the web using a self-hosted SearXNG instance",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("query", help="Search query")
    parser.add_argument(
        "--num", type=int, default=DEFAULT_NUM_RESULTS, metavar="N",
        help=f"Number of results (default: {DEFAULT_NUM_RESULTS})",
    )
    parser.add_argument(
        "--category", default=None, metavar="CAT",
        help='Result categories, comma-separated (e.g. "general,news")',
    )
    parser.add_argument(
        "--engine", default=None, metavar="ENGINE",
        help="Restrict to engines, comma-separated (e.g. exaapi,duckduckgo)",
    )
    parser.add_argument(
        "--language", default=None, metavar="LANG",
        help="Language code (e.g. en, sv)",
    )
    parser.add_argument("--site", default=None, metavar="DOMAIN",
                        help="Restrict to a single domain (adds a site: operator)")
    parser.add_argument("--from", dest="from_date", default=None, metavar="DATE",
                        help="Start published date (ISO 8601, e.g. 2025-01-01)")
    parser.add_argument("--to", dest="to_date", default=None, metavar="DATE",
                        help="End published date (ISO 8601, e.g. 2025-06-01)")
    parser.add_argument(
        "--time-range", dest="time_range", default=None,
        choices=list(VALID_TIME_RANGES), metavar="RANGE",
        help="Native SearXNG window: day|month|year",
    )
    parser.add_argument(
        "--safesearch", type=int, choices=(0, 1, 2), default=None,
        help="Safe search: 0 off, 1 moderate, 2 strict",
    )
    parser.add_argument(
        "--endpoint", default=None, metavar="URL",
        help="SearXNG base URL (default: $SEARXNG_URL or $SEARXNG_ENDPOINT)",
    )
    return parser.parse_args(argv)


def resolve_endpoint(args):
    """Base URL for the instance: flag > env. There is no built-in default."""
    if args.endpoint:
        return args.endpoint.rstrip("/")
    for var in ("SEARXNG_URL", "SEARXNG_ENDPOINT"):
        value = os.environ.get(var)
        if value:
            return value.rstrip("/")
    print(
        "Error: no SearXNG endpoint configured. Set SEARXNG_URL "
        "(or SEARXNG_ENDPOINT), or pass --endpoint URL.",
        file=sys.stderr,
    )
    sys.exit(2)


def parse_date(value):
    """Parse an ISO 8601 date/datetime into an aware UTC datetime.

    Returns a (datetime, date_only) tuple, or (None, False) when unparseable.
    """
    if not value:
        return None, False
    text = value.strip()
    date_only = "T" not in text and " " not in text
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        try:
            dt = datetime.strptime(text, "%Y-%m-%d")
        except ValueError:
            return None, False
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc), date_only


def compute_time_range(args):
    """Map --from to the smallest native SearXNG time_range that covers it."""
    if args.time_range:
        return args.time_range
    start, _ = parse_date(args.from_date)
    if start is None:
        return None
    age = datetime.now(timezone.utc) - start
    if age <= timedelta(days=1, hours=1):
        return "day"
    if age <= timedelta(days=31):
        return "month"
    if age <= timedelta(days=366):
        return "year"
    return None


def build_request_url(endpoint, args):
    query = args.query.strip()
    if args.site:
        query = f"{query} site:{args.site}"

    params = {"q": query, "format": "json", "pageno": "1"}
    if args.category:
        params["categories"] = args.category
    if args.engine:
        params["engines"] = args.engine
    if args.language:
        params["language"] = args.language
    if args.safesearch is not None:
        params["safesearch"] = str(args.safesearch)
    time_range = compute_time_range(args)
    if time_range:
        params["time_range"] = time_range

    return f"{endpoint}/search?" + urllib.parse.urlencode(params)


def filter_by_date(results, args):
    """Drop dated results outside [--from, --to]; keep undated results.

    SearXNG's time_range is only day/month/year, so exact bounds are enforced
    client-side using the per-result publishedDate.
    """
    start, _ = parse_date(args.from_date)
    end, end_date_only = parse_date(args.to_date)
    if start is None and end is None:
        return results

    end_exclusive = None
    if end is not None:
        end_exclusive = end + timedelta(days=1) if end_date_only else end

    kept = []
    for result in results:
        published = result.get("publishedDate") or result.get("published_date")
        dt, _ = parse_date(published)
        if dt is None:
            kept.append(result)
            continue
        if start is not None and dt < start:
            continue
        if end_exclusive is not None and dt > end_exclusive:
            continue
        kept.append(result)
    return kept


def clean_text(text):
    """Strip formatting artifacts from snippet text."""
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
    # Remove truncation artifacts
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
    """Clean, then truncate text to max_chars with an ellipsis if needed."""
    text = clean_text(text)
    if len(text) > max_chars:
        return text[:max_chars - 1].rstrip() + '…'
    return text


def format_result(index, result):
    title = result.get("title") or "Untitled"
    url = result.get("url", "")
    published = (result.get("publishedDate") or result.get("published_date") or "")[:10]
    content = truncate(result.get("content") or result.get("snippet") or "")

    lines = [f"[{index}] {title}", f"    {url}"]
    if published:
        lines.append(f"    {published}")
    if content:
        lines.append(f"    > {content}")
    return "\n".join(lines)


def search(args):
    endpoint = resolve_endpoint(args)
    url = build_request_url(endpoint, args)

    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "searxng-search-cli/1.0",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        _handle_http_error(e, endpoint)
        return
    except urllib.error.URLError as e:
        print(f"Error: Could not reach SearXNG at {endpoint} — {e.reason}", file=sys.stderr)
        sys.exit(1)
    except json.JSONDecodeError:
        print(
            f"Error: SearXNG at {endpoint} did not return JSON. "
            "Is `json` included in `search.formats` in the instance settings?",
            file=sys.stderr,
        )
        sys.exit(1)

    results = filter_by_date(data.get("results") or [], args)
    results = results[: max(args.num, 0)]

    if not results:
        _report_no_results(data)
        return

    print("\n\n".join(format_result(i, r) for i, r in enumerate(results, start=1)))


def _report_no_results(data):
    unresponsive = data.get("unresponsive_engines") or []
    if unresponsive:
        details = "; ".join(f"{name} ({reason})" for name, reason in unresponsive)
        print(f"(no results found — upstream engines failed: {details})")
    else:
        print("(no results found)")


def _handle_http_error(e, endpoint):
    status = e.code
    messages = {
        400: f"Bad request — check your parameters. Is {endpoint} a SearXNG instance?",
        401: "Unauthorized — the SearXNG instance requires authentication.",
        403: (
            "Forbidden — the JSON API is disabled. Add `json` to `search.formats` "
            "in the instance's settings.yml."
        ),
        404: f"Not found — is {endpoint} a SearXNG base URL (without a trailing /search)?",
        429: "Rate limit exceeded. Wait a moment and try again.",
    }

    if status in messages:
        print(f"Error (HTTP {status}): {messages[status]}", file=sys.stderr)
    elif 500 <= status < 600:
        print(f"Error (HTTP {status}): SearXNG server error. Try again later.", file=sys.stderr)
    else:
        print(f"Error (HTTP {status}): {e.reason}", file=sys.stderr)
    sys.exit(1)


if __name__ == "__main__":
    search(parse_args())
