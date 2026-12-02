#!/usr/bin/env python3
"""Generate or edit images through the CoreX AI gateway.

The gateway is OpenAI-compatible for the Images API (POST /v1/images/generations).
This script builds the request, decodes the returned base64 image bytes, and writes one
file per image. It has no external dependencies beyond the Python standard library.

Usage:
    imager.py -p "a neon smiley" -o smiley.png
    imager.py -p "a neon smiley" --aspect-ratio 16:9 --quality high
    imager.py -p "paint this blue" -r ./photo.png -o blue.png
    imager.py --list-models
    imager.py --dry-run -p "test" -o test.png

Environment:
    GW_BASE_URL  gateway API base URL (required; no built-in default)
    GW_API_KEY   gateway API key (or set it in the nearest .env)
"""

import argparse
import base64
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.request

DEFAULT_MODEL = "openai/gpt-image-2.6-sunburst"
VALID_FORMATS = ("png", "jpeg", "webp", "gif")
VALID_ASPECT_RATIOS = ("1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9", "auto")
VALID_QUALITIES = ("auto", "low", "medium", "high", "xhigh", "max")
VALID_BACKGROUNDS = ("auto", "transparent", "opaque")


def fail(message, code=1):
    print(f"imager: {message}", file=sys.stderr)
    raise SystemExit(code)


def resolve_api_key(explicit=None):
    """Return the API key from --api-key, $GW_API_KEY, or the nearest .env."""
    if explicit:
        return explicit
    if os.environ.get("GW_API_KEY"):
        return os.environ["GW_API_KEY"]
    directory = os.getcwd()
    while True:
        env_path = os.path.join(directory, ".env")
        if os.path.isfile(env_path):
            try:
                with open(env_path, encoding="utf-8") as handle:
                    for line in handle:
                        line = line.strip()
                        if not line or line.startswith("#") or "=" not in line:
                            continue
                        key, value = line.split("=", 1)
                        key = key.strip().removeprefix("export ").strip()
                        if key == "GW_API_KEY":
                            return value.strip().strip("'\"")
            except OSError:
                pass
        parent = os.path.dirname(directory)
        if parent == directory:
            break
        directory = parent
    fail("GW_API_KEY is not set (environment or nearest .env)", 2)


def endpoint_url(endpoint, path):
    return endpoint.rstrip("/") + path


def reference_url(reference):
    """Turn a local file into a data URL; pass http(s)/data URLs through."""
    if reference.startswith(("http://", "https://", "data:")):
        return reference
    path = os.path.abspath(os.path.expanduser(reference))
    if not os.path.isfile(path):
        fail(f"reference image not found: {reference}", 2)
    mime = mimetypes.guess_type(path)[0] or "image/png"
    with open(path, "rb") as handle:
        encoded = base64.b64encode(handle.read()).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def build_payload(args):
    payload = {
        "model": args.model,
        "prompt": read_prompt(args),
        "n": args.n,
        "output_format": args.format,
    }
    for field, value in (
        ("aspect_ratio", args.aspect_ratio),
        ("quality", args.quality),
        ("background", args.background),
        ("output_compression", args.compression),
    ):
        if value is not None:
            payload[field] = value
    if args.reference:
        payload["input_references"] = [
            {"type": "image_url", "image_url": {"url": reference_url(ref)}}
            for ref in args.reference
        ]
    return payload


def read_prompt(args):
    prompt = None
    if args.prompt_file:
        try:
            with open(args.prompt_file, encoding="utf-8") as handle:
                prompt = handle.read().strip()
        except OSError as exc:
            fail(f"cannot read --prompt-file: {exc}", 2)
    elif args.prompt:
        prompt = args.prompt.strip()
    elif not sys.stdin.isatty():
        prompt = sys.stdin.read().strip()
    if not prompt:
        fail("a prompt is required (-p/--prompt or --prompt-file)", 2)
    return prompt


def request_json(url, api_key, payload=None, timeout=300):
    data = None
    headers = {"Authorization": f"Bearer {api_key}"}
    method = "GET"
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
        method = "POST"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        try:
            error = json.loads(body).get("error", {})
            message = error.get("message") or body
            code = error.get("code")
        except (json.JSONDecodeError, AttributeError):
            message, code = body, None
        fail(f"HTTP {exc.code}: {message}" + (f" (code {code})" if code else ""), 3)
    except urllib.error.URLError as exc:
        fail(f"cannot reach {url}: {exc.reason}", 3)
    except json.JSONDecodeError:
        fail("gateway returned a non-JSON response", 3)


def output_paths(out, fmt, count, timestamp):
    if not out:
        out = f"imager-{timestamp}.{fmt}"
    stem, ext = os.path.splitext(out)
    if not ext:
        ext = f".{fmt}"
    if count == 1:
        return [stem + ext]
    return [f"{stem}-{index}{ext}" for index in range(1, count + 1)]


def image_bytes(item):
    if item.get("b64_json"):
        return base64.b64decode(item["b64_json"])
    if item.get("url"):
        try:
            with urllib.request.urlopen(item["url"], timeout=300) as response:
                return response.read()
        except urllib.error.URLError as exc:
            fail(f"cannot download image URL: {exc.reason}", 3)
    fail("response item has neither b64_json nor url", 3)


def list_models(endpoint, api_key, timeout):
    response = request_json(endpoint_url(endpoint, "/models"), api_key, timeout=timeout)
    for model in response.get("data", []):
        modes = (model.get("metadata") or {}).get("modes") or []
        if "image_generation" in modes or "image_edit" in modes:
            print(model.get("id", ""))
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Generate or edit images through the CoreX AI gateway",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__.split("Usage:", 1)[1] if "Usage:" in __doc__ else None,
    )
    parser.add_argument("-p", "--prompt", help="text description of the desired image")
    parser.add_argument("-f", "--prompt-file", metavar="FILE", help="read the prompt from FILE")
    parser.add_argument("-o", "--out", metavar="PATH", help="output file (default: imager-<timestamp>.<fmt>)")
    parser.add_argument("-m", "--model", default=DEFAULT_MODEL, help=f"model id (default: {DEFAULT_MODEL})")
    parser.add_argument("-r", "--reference", action="append", metavar="URL|FILE",
                        help="reference image for image-to-image (repeatable, max 16)")
    parser.add_argument("--aspect-ratio", choices=VALID_ASPECT_RATIOS, metavar="RATIO",
                        help="aspect ratio, e.g. 16:9")
    parser.add_argument("--format", choices=VALID_FORMATS, default="png", metavar="FMT",
                        help="output encoding: png, jpeg, webp, gif (default: png)")
    parser.add_argument("--quality", choices=VALID_QUALITIES, metavar="LEVEL",
                        help="rendering quality (default: provider default)")
    parser.add_argument("--background", choices=VALID_BACKGROUNDS, metavar="MODE",
                        help="background: auto, transparent, opaque")
    parser.add_argument("-n", "--n", type=int, default=1, metavar="N",
                        help="number of images, 1-10 (default: 1)")
    parser.add_argument("--compression", type=int, metavar="0-100",
                        help="compression for jpeg/webp output (ignored for png)")
    parser.add_argument("--endpoint", default=os.environ.get("GW_BASE_URL"),
                        help="gateway API base (required: $GW_BASE_URL)")
    parser.add_argument("--api-key", help="API key (default: $GW_API_KEY or nearest .env)")
    parser.add_argument("--timeout", type=int, default=300, metavar="SECONDS",
                        help="request timeout (default: 300)")
    parser.add_argument("--list-models", action="store_true", help="list image models and exit")
    parser.add_argument("--dry-run", action="store_true", help="print the payload and exit")
    parser.add_argument("--raw", metavar="FILE", help="write the raw JSON response to FILE")
    parser.add_argument("--json", action="store_true", help="print a JSON result summary")
    parser.add_argument("-q", "--quiet", action="store_true", help="only print output paths")
    args = parser.parse_args(argv)

    if not args.endpoint:
        fail("GW_BASE_URL is not set (set the environment variable or pass --endpoint)", 2)

    api_key = resolve_api_key(args.api_key)

    if args.list_models:
        return list_models(args.endpoint, api_key, args.timeout)

    if args.n < 1 or args.n > 10:
        fail("--n must be between 1 and 10", 2)
    if args.compression is not None and not 0 <= args.compression <= 100:
        fail("--compression must be between 0 and 100", 2)
    if args.reference and len(args.reference) > 16:
        fail("at most 16 --reference images are supported", 2)
    if args.background == "transparent" and args.format not in ("png", "webp"):
        fail("--background transparent requires --format png or webp", 2)

    payload = build_payload(args)

    if args.dry_run:
        printable = json.loads(json.dumps(payload))
        for reference in printable.get("input_references", []):
            url = reference["image_url"]["url"]
            if len(url) > 80:
                reference["image_url"]["url"] = url[:60] + f"... ({len(url)} chars)"
        print(json.dumps(printable, indent=2))
        return 0

    started = time.monotonic()
    response = request_json(
        endpoint_url(args.endpoint, "/images/generations"),
        api_key,
        payload=payload,
        timeout=args.timeout,
    )
    elapsed = time.monotonic() - started

    if args.raw:
        with open(args.raw, "w", encoding="utf-8") as handle:
            json.dump(response, handle, indent=2)
            handle.write("\n")

    items = response.get("data") or []
    if not items:
        fail("gateway returned no images", 3)

    timestamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    paths = output_paths(args.out, args.format, len(items), timestamp)
    results = []
    for path, item in zip(paths, items):
        content = image_bytes(item)
        parent = os.path.dirname(os.path.abspath(path))
        os.makedirs(parent, exist_ok=True)
        with open(path, "wb") as handle:
            handle.write(content)
        results.append({"path": path, "bytes": len(content)})

    provider = response.get("provider")
    usage = response.get("usage") or {}
    if args.json:
        print(json.dumps({
            "files": results,
            "provider": provider,
            "usage": usage,
            "elapsed_seconds": round(elapsed, 2),
        }, indent=2))
    else:
        for path in results:
            print(path["path"])
        if not args.quiet:
            detail = f"wrote {len(results)} image(s)"
            if provider:
                detail += f" via {provider}"
            detail += f" in {elapsed:.1f}s"
            tokens = usage.get("total_tokens")
            if tokens:
                detail += f" ({tokens} tokens; the gateway records image cost as $0)"
            print(detail, file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
