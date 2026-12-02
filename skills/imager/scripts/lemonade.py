#!/usr/bin/env python3
"""Generate / edit images against the CoreX Lemonade server (model-agnostic).

Docs-free quickstart:
    ./lemonade.py -m Z-Image-Turbo "a lighthouse on a rocky cliff at sunset, painterly"
    ./lemonade.py -m SDXL-Turbo "cyberpunk street market, neon, rain" -o street.png --seed 7 --steps 6
    ./lemonade.py -m Z-Image-Turbo "portrait of an old fisherman" --size 768x1024 --cfg 1.5
    ./lemonade.py -m SDXL-Turbo "fox in a forest" -n 4 -o fox      # fox_1.png .. fox_4.png
    ./lemonade.py -m SDXL-Turbo "make this watercolor" --init photo.png -o painted.png
    ./lemonade.py --list-models                                   # what can I use?

The model is mandatory: no default, nothing taken from the environment. Whatever you
omit from --size / --steps / --cfg is left out of the request, so the server applies that
model's own image_defaults (e.g. SDXL-Turbo 512x512/4 steps, Z-Image-Turbo 1024x1024/9 steps).

Server-side facts (verified against the live server, lemond 2026.45.3, 2026-11-09):
  * honoured: model, prompt, size (WxH, ignored if unparsable), n, seed, steps, cfg_scale,
    response_format (b64_json|url), output_format (png|jpeg).
  * silently ignored: negative_prompt, sampler, scheduler, guidance, clip_skip, eta,
    style_preset, and `strength` on /images/edits.
  * the server default seed is a fixed 42, so identical requests repeat the same image.
    This script picks a random seed unless --seed is given.
  * n>1 uses seed, seed+1, seed+2, ...
  * the server cancels a backend request that exceeds `global_timeout` (900s since
    2026-11-09, was 300s) and returns HTTP 500 "CURL error: Timeout was reached".
    Nothing is salvaged. Qwen-Image at 1024x1024 is the only render that gets close
    (~260s rocm, ~330s vulkan).

COMPUTE BACKENDS (sd-cpp recipe; the image models do not all want the same one):
  Two prebuilt sd-server trees are installed -- `rocm` and `vulkan` (cpu is installable,
  cuda unsupported) -- and the choice is PER MODEL, stored server-side in
  /var/lib/lemonade/recipe_options.json. Measured 1024x1024, fixed seed, default steps:
      SDXL-Turbo             rocm 10.3s   vulkan  9.1s   -> vulkan
      Flux-2-Klein-9B-GGUF   rocm 46.1s   vulkan 30.9s   -> vulkan
      Z-Image-Turbo         rocm 160.6s  vulkan 77.8s   -> vulkan
      Qwen-Image-2512-GGUF  rocm 258.5s  vulkan 331.2s  -> rocm (it offloads to CPU,
                                                            where the HIP build wins)
  Vulkan is the right default for the turbo models; Qwen-Image is the exception.
  Switching a model's backend is a POST to /api/v1/load, and it is NOT a per-request
  parameter (it relaunches sd-server from the other tree, ~1-2s, plus a slower first
  generation), e.g.:
      curl -s -X POST -H 'Content-Type: application/json' \
        -d '{"model_name":"Z-Image-Turbo","sd-cpp_backend":"vulkan","save_options":true}' \
        "$LEMONADE_URL/load"
  Without "save_options": true the change lasts until the model is next evicted; WITH it,
  the write is LOSSY -- it persists the load-time option set, so a bare load it will reset
  sizes (it once dropped Z-Image-Turbo's default from 1024 to 512). When persisting, send
  the full option set you want (width/height/steps/cfg_scale included).
  Choosing a backend is not something this script does: it passes no backend, so the model
  uses whichever one is stored. Report timings you observe, not assumptions.

Env vars: LEMONADE_URL (required, no built-in default), LEMONADE_API_KEY (no key needed today).
"""

from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import os
import random
import re
import secrets
import sys
import time
import urllib.error
import urllib.request

class ApiError(RuntimeError):
    pass


def resolve_base_url(explicit: str | None = None) -> str:
    """Return the Lemonade API base URL from --url or $LEMONADE_URL; fail if unset."""
    value = explicit or os.environ.get("LEMONADE_URL")
    if not value:
        raise ApiError(
            "LEMONADE_URL is not set. Point it at the Lemonade API base URL "
            "(e.g. http://<host>:<port>/api/v1), or pass --url."
        )
    return value.rstrip("/")


def _headers(extra: dict[str, str] | None = None) -> dict[str, str]:
    headers = {"Accept": "application/json"}
    key = os.environ.get("LEMONADE_API_KEY")
    if key:
        headers["Authorization"] = f"Bearer {key}"
    if extra:
        headers.update(extra)
    return headers


def _request(url: str, *, body: bytes | None = None, content_type: str | None = None,
             timeout: float = 900.0) -> dict:
    headers = _headers({"Content-Type": content_type} if content_type else None)
    req = urllib.request.Request(url, data=body, headers=headers, method="POST" if body else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode(errors="replace")
        raise ApiError(f"HTTP {exc.code} from {url}: {detail[:1000]}") from None
    except urllib.error.URLError as exc:
        raise ApiError(f"Cannot reach {url}: {exc.reason}") from None


def list_image_models(base_url: str | None = None, timeout: float = 60.0) -> list[dict]:
    """Image-capable models on the server, with their default generation settings."""
    base_url = resolve_base_url(base_url)
    body = _request(f"{base_url}/models", timeout=timeout)
    models = body.get("data", body if isinstance(body, list) else [])
    return [
        m for m in models
        if "image" in (m.get("labels") or []) or m.get("recipe") in ("sd-cpp", "sd-server")
    ]


def _defaults(model_info: dict) -> str:
    d = model_info.get("image_defaults") or {}
    if not d:
        return ""
    size = f"{d.get('width', '?')}x{d.get('height', '?')}"
    return f"size={size} steps={d.get('steps', '?')} cfg={d.get('cfg_scale', '?')}"


def generate(
    prompt: str,
    *,
    model: str,
    base_url: str | None = None,
    size: str | None = None,
    steps: int | None = None,
    cfg_scale: float | None = None,
    seed: int | None = None,
    n: int = 1,
    output_format: str | None = None,
    timeout: float = 900.0,
) -> list[bytes]:
    """Text-to-image via the OpenAI-compatible POST /images/generations."""
    base_url = resolve_base_url(base_url)
    payload: dict[str, object] = {
        "model": model,
        "prompt": prompt,
        "n": n,
        "response_format": "b64_json",
    }
    # Only send what was asked for: omitted knobs fall back to the model's own defaults.
    if size:
        payload["size"] = size
    if steps is not None:
        payload["steps"] = steps
    if cfg_scale is not None:
        payload["cfg_scale"] = cfg_scale
    if seed is not None:
        payload["seed"] = seed
    if output_format:
        payload["output_format"] = output_format

    body = _request(
        f"{base_url}/images/generations",
        body=json.dumps(payload).encode(),
        content_type="application/json",
        timeout=timeout,
    )
    return _decode(body)


def edit(
    image_path: str,
    prompt: str,
    *,
    model: str,
    base_url: str | None = None,
    strength: float = 0.6,
    steps: int | None = None,
    cfg_scale: float | None = None,
    seed: int | None = None,
    n: int = 1,
    timeout: float = 900.0,
) -> list[bytes]:
    """Image-to-image via POST /images/edits (multipart/form-data)."""
    base_url = resolve_base_url(base_url)
    with open(image_path, "rb") as fh:
        image = fh.read()
    ctype = mimetypes.guess_type(image_path)[0] or "image/png"

    fields: dict[str, str] = {
        "model": model,
        "prompt": prompt,
        "response_format": "b64_json",
        "strength": str(strength),
        "n": str(n),
    }
    if steps is not None:
        fields["steps"] = str(steps)
    if cfg_scale is not None:
        fields["cfg_scale"] = str(cfg_scale)
    if seed is not None:
        fields["seed"] = str(seed)

    boundary = f"----lemonade{secrets.token_hex(8)}"
    parts: list[bytes] = []
    for name, value in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'
            f"{value}\r\n".encode()
        )
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="image"; '
        f'filename="{os.path.basename(image_path)}"\r\n'
        f"Content-Type: {ctype}\r\n\r\n".encode()
        + image
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode())

    body = _request(
        f"{base_url}/images/edits",
        body=b"".join(parts),
        content_type=f"multipart/form-data; boundary={boundary}",
        timeout=timeout,
    )
    return _decode(body)


def _decode(body: dict) -> list[bytes]:
    items = body.get("data") or []
    if not items:
        raise ApiError(f"No image in response: {json.dumps(body)[:1000]}")
    blobs = []
    for item in items:
        if item.get("b64_json"):
            blobs.append(base64.b64decode(item["b64_json"]))
        elif item.get("url"):
            with urllib.request.urlopen(item["url"], timeout=120) as resp:
                blobs.append(resp.read())
        else:
            raise ApiError(f"Unsupported response item: {json.dumps(item)[:300]}")
    return blobs


def png_info(blob: bytes) -> dict[str, str]:
    """Read the embedded PNG text chunk that sd.cpp writes (prompt/steps/seed/...)."""
    info: dict[str, str] = {}
    if not blob.startswith(b"\x89PNG\r\n\x1a\n"):
        return info
    i = 8
    while i + 8 <= len(blob):
        length = int.from_bytes(blob[i : i + 4], "big")
        ctype = blob[i + 4 : i + 8]
        if ctype in (b"tEXt", b"iTXt"):
            key, _, value = blob[i + 8 : i + 8 + length].partition(b"\x00")
            info[key.decode(errors="replace")] = value.decode(errors="replace")
        i += 12 + length
    params = info.get("parameters", "")
    for field in ("Steps", "CFG scale", "Seed", "Size", "Model"):
        m = re.search(rf"{field}: (\S+?)(?:,|$)", params)
        if m:
            info[field.lower()] = m.group(1)
    return info


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Generate images with a Lemonade image model (model is required).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "models: SDXL-Turbo (512x512, 4 steps, cfg 1.0) / Z-Image-Turbo (1024x1024, 9 steps, cfg 1.0);\n"
            "any other --list-models entry works too. Omitted knobs use the model's own defaults.\n"
            "tweakables: --steps (4 for SDXL-Turbo, 9 for Z-Image-Turbo), --cfg (1.0; 1.2-2.0 adds punch,\n"
            ">=3 destroys the image), --seed, --size (multiples of 64).\n"
            "note: negative prompts, samplers and --strength are silently ignored by this server."
        ),
    )
    ap.add_argument("prompt", nargs="?", help="text prompt")
    ap.add_argument("-m", "--model", required=False, help="model id, e.g. Z-Image-Turbo (REQUIRED unless --list-models)")
    ap.add_argument("--list-models", action="store_true", help="list image models on the server and exit")
    ap.add_argument("-o", "--out", default="output.png", help="output file (n>1: _1.._N added)")
    ap.add_argument("-n", "--num", type=int, default=1, help="number of images")
    ap.add_argument("--size", help="WxH; omit for the model default (multiples of 64)")
    ap.add_argument("--steps", type=int, help="sampling steps; omit for the model default")
    ap.add_argument("--cfg", dest="cfg_scale", type=float, help="CFG scale; omit for the model default (1.0)")
    ap.add_argument("--seed", type=int, help="seed; default random (server default is a fixed 42)")
    ap.add_argument("--init", metavar="IMAGE", help="source image -> img2img via /images/edits")
    ap.add_argument("--strength", type=float, default=0.6,
                    help="img2img denoise strength (--init; currently a no-op server-side)")
    ap.add_argument("--format", dest="output_format", choices=["png", "jpeg"], help="encode format")
    ap.add_argument("--url", default=None, help="API base (required: $LEMONADE_URL)")
    ap.add_argument("--timeout", type=float, default=900.0)
    ap.add_argument("-q", "--quiet", action="store_true", help="no parameter echo")
    args = ap.parse_args()

    try:
        args.url = resolve_base_url(args.url)
    except ApiError as exc:
        ap.error(str(exc))

    if args.list_models:
        try:
            models = list_image_models(args.url)
        except ApiError as exc:
            sys.exit(str(exc))
        for m in models:
            print(f"{m.get('id'):<28} {m.get('recipe', ''):<10} {_defaults(m)}")
        return

    if not args.model:
        ap.error("the model name is required: -m <model>  (see --list-models)")
    if not args.prompt:
        ap.error("the prompt is required")

    seed = args.seed if args.seed is not None else random.randint(1, 2**31 - 1)
    started = time.time()
    try:
        if args.init:
            blobs = edit(
                args.init, args.prompt, model=args.model, base_url=args.url,
                strength=args.strength, steps=args.steps, cfg_scale=args.cfg_scale,
                seed=seed, n=args.num, timeout=args.timeout,
            )
        else:
            blobs = generate(
                args.prompt, model=args.model, base_url=args.url, size=args.size,
                steps=args.steps, cfg_scale=args.cfg_scale, seed=seed, n=args.num,
                output_format=args.output_format, timeout=args.timeout,
            )
    except ApiError as exc:
        message = str(exc)
        if "model_not_found" in message:
            try:
                names = ", ".join(m.get("id", "?") for m in list_image_models(args.url))
            except ApiError:
                names = "(could not fetch model list)"
            sys.exit(f"Unknown model {args.model!r}. Image models: {names}")
        sys.exit(message)

    root, ext = os.path.splitext(args.out)
    ext = ext or (".jpg" if args.output_format == "jpeg" else ".png")
    single = args.out if os.path.splitext(args.out)[1] else args.out + ext
    for i, blob in enumerate(blobs, 1):
        path = single if len(blobs) == 1 else f"{root}_{i}{ext}"
        with open(path, "wb") as fh:
            fh.write(blob)
        detail = png_info(blob)
        info = " ".join(
            f"{k}={detail[k]}" for k in ("steps", "cfg scale", "seed", "size") if k in detail
        )
        print(f"{path}  {len(blob) / 1024:.0f} KB  {info}".rstrip())
    if not args.quiet:
        print(f"{len(blobs)} image(s) in {time.time() - started:.1f}s | model={args.model} "
              f"prompt={args.prompt!r} seed={seed}")


if __name__ == "__main__":
    main()
