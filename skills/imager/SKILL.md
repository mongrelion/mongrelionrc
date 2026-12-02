---
name: imager
description: >
  Generate and edit images with the CoreX image stack. Two backends: the CoreX
  AI gateway (OpenRouter-backed, paid, best quality) and the local Lemonade
  server (free/unmetered, SDXL-Turbo and Z-Image-Turbo on the Strix Halo).
  Both endpoints come from environment variables (`GW_BASE_URL` and
  `LEMONADE_URL`); there are no built-in defaults. Use when the user asks to create,
  generate, draw, render, illustrate, or edit an image, artwork, illustration,
  icon, logo concept, photo, or visual asset from a text prompt or reference
  image — including requests for “free”, “local”, “draft”, or “fast” images
  versus “the good stuff”.
license: MIT
allowed-tools: Bash, Read, Write
metadata:
  color: purple
  emoji: 🎨
  vibe: Right model, right backend — pixels either way.
---

# Imager — gateway + Lemonade

Two independent backends, both OpenAI-compatible, both writing images to disk:

| Backend | Script | What it is |
|---|---|---|
| **Gateway** | `scripts/imager.py` | CoreX gateway (GoModel) → OpenRouter, currently `openai/gpt-image-2.6-sunburst`. Paid, best quality. Needs `$GW_BASE_URL`. |
| **Lemonade** | `scripts/lemonade.py` | Local Lemonade server (Strix Halo), four image models — `SDXL-Turbo`, `Z-Image-Turbo`, `Flux-2-Klein-9B-GGUF`, `Qwen-Image-2512-GGUF` — each on its own tuned compute backend (see § Lemonade backends). Free/unmetered, fast drafts. Needs `$LEMONADE_URL`. |

Both scripts read their endpoint from the environment and exit with code 2 if it is
missing: `GW_BASE_URL` for the gateway and `LEMONADE_URL` for Lemonade. There are no
built-in default URLs.

The caller chooses the backend by choosing the script. **The skill does not
auto-route**: pick deliberately from the table below (or ask the user when the
choice is not obvious).

## Routing: which backend?

| Intent | Backend | Typical invocation |
|---|---|---|
| Final asset, complex composition, text inside the image, best quality | **Gateway** | `imager.py -m openai/gpt-image-2.6-sunburst …` |
| Draft, iterate on a prompt, bulk variants, quick preview | **Lemonade** | `lemonade.py -m Z-Image-Turbo …` |
| Prompt must stay local / not leave the network | **Lemonade** | any local model |
| Best quality that stays local, or a 9B/20B render | **Lemonade** | `lemonade.py -m Flux-2-Klein-9B-GGUF …` (31 s @1024²) or `-m Qwen-Image-2512-GGUF` (4–5.5 min) |
| Gateway is down, or no API key is available | **Lemonade** | any local model |
| Deterministic control over `seed`, `steps`, `cfg`, `size` | **Lemonade** | `--seed`, `--steps`, `--cfg`, `--size` |
| Unified gateway audit/usage, or an edit with up to 16 references | **Gateway** | `imager.py -r …` |

“Free” means local and unmetered, not costless: Lemonade uses the shared Strix
Halo, contending with other local inference workloads. Sensible default: **draft locally,
render the final on the gateway** — or go straight to the gateway when quality
matters more than time.

## Quick start

No dependencies beyond the Python standard library.

### Gateway (`scripts/imager.py`)

```bash
# basic generation
python3 scripts/imager.py -p "a neon smiley face" -o smiley.png

# pick geometry and quality
python3 scripts/imager.py \
  -p "editorial photo of a corner storefront at blue hour" \
  --aspect-ratio 16:9 --quality high -o storefront.png

# edit an existing image (image-to-image)
python3 scripts/imager.py -p "repaint this room in warm oak tones" \
  -r ./room.png -o room-oak.png

# transparent icon
python3 scripts/imager.py -p "flat white glyph of a paper plane" \
  --background transparent --format png -o plane.png
```

Output is one path per line on stdout; progress, provider, and elapsed generation
time go to stderr. `--json` prints a machine-readable result summary instead.

### Lemonade (`scripts/lemonade.py`)

The model is **required** — there is no default. Omitted knobs use that model's
own server defaults.

```bash
# free/local draft
python3 scripts/lemonade.py -m Z-Image-Turbo "a lighthouse on a rocky cliff at sunset, painterly" -o lighthouse.png

# fast, small, seed-controlled
python3 scripts/lemonade.py -m SDXL-Turbo "cyberpunk street market, neon, rain" \
  -o street.png --seed 7 --steps 6

# explicit size and CFG
python3 scripts/lemonade.py -m Z-Image-Turbo "portrait of an old fisherman" \
  --size 768x1024 --cfg 1.5 -o fisherman.png

# image-to-image
python3 scripts/lemonade.py -m SDXL-Turbo "make this watercolor" \
  --init photo.png -o painted.png

# discover what the server can run
python3 scripts/lemonade.py --list-models
```

Output differs from the gateway script: each image prints as
`<path>  <N> KB  steps=… cfg scale=… seed=… size=…` (the last values come from
the PNG metadata the server writes), followed by a summary line
`N image(s) in Xs | model=… prompt=… seed=…` unless `-q` is given.

## Gateway script options (`scripts/imager.py`)

| Option | Meaning |
|---|---|
| `-p, --prompt TEXT` | Prompt. Read from stdin when piped if omitted. |
| `-f, --prompt-file FILE` | Read the prompt from a file. |
| `-o, --out PATH` | Output path (default `imager-<timestamp>.<fmt>`). For several images the index is inserted before the extension. Parent dirs are created. |
| `-r, --reference URL\|FILE` | Reference image for image-to-image; repeatable, max 16. Local files become base64 data URLs. |
| `--aspect-ratio RATIO` | `1:1`, `3:2`, `2:3`, `4:3`, `3:4`, `16:9`, `9:16`, `21:9`, `auto`. |
| `--format FMT` | `png` (default), `jpeg`, `webp`, `gif`. |
| `--quality LEVEL` | `auto`, `low`, `medium`, `high`, `xhigh`, `max`. |
| `--background MODE` | `auto`, `transparent`, `opaque` (transparent needs png/webp). |
| `-n N` | Images to request, 1–10. Providers may return fewer. |
| `--compression 0-100` | jpeg/webp compression; ignored for png. |
| `-m, --model ID` | Model id (default `openai/gpt-image-2.6-sunburst`). |
| `--endpoint URL` | API base (default `$GW_BASE_URL`; required, no built-in default). |
| `--api-key KEY` | Key override (default `$GW_API_KEY` or nearest `.env`). |
| `--list-models` | List configured image models and exit. |
| `--dry-run` | Print the JSON payload without sending it (references are elided). |
| `--raw FILE` | Save the raw gateway response. |
| `--json` | Print `{files, provider, usage, elapsed_seconds}` as JSON. |
| `-q, --quiet` | Print only output paths. |

Exit codes: `0` success, `2` bad usage/config, `3` gateway or network error.

## Lemonade script options (`scripts/lemonade.py`)

| Option | Meaning |
|---|---|
| `prompt` | Positional text prompt (required). |
| `-m, --model ID` | Model id (required), e.g. `Z-Image-Turbo`, `SDXL-Turbo`. |
| `--list-models` | List image models with their default size/steps/cfg, and exit. |
| `-o, --out PATH` | Output path (default `output.png`); `n > 1` adds `_1.._N`. Parent dirs are not created. |
| `-n, --num N` | Number of images. Successive images use `seed+1`, `seed+2`, … |
| `--size WxH` | Output size (multiples of 64); omit for the model default. |
| `--steps N` | Sampling steps; omit for the model default. |
| `--cfg FLOAT` | CFG scale; omit for the model default (1.0). Values ≥3 destroy the image. |
| `--seed N` | Fixed seed. Default: random (the server's own default is a fixed 42). |
| `--init IMAGE` | Source image → image-to-image via `/images/edits`. |
| `--strength FLOAT` | img2img denoise strength (default 0.6; currently a no-op server-side). |
| `--format {png,jpeg}` | Output encoding. |
| `--url URL` | API base (default `$LEMONADE_URL`; required, no built-in default). |
| `--timeout SECONDS` | Request timeout (default 900). |
| `-q, --quiet` | Suppress the final parameter echo. |

Environment: `LEMONADE_URL` (**required** — the script exits if it is unset) and
`LEMONADE_API_KEY` (no key needed today). The script header carries the full list
of server-side facts — what is honoured vs. silently ignored.

## Workflow

1. **Choose the backend first**, before writing the command. Use the routing
   table; if the user asked for “free”, “local”, “quick”, or “draft”, use
   Lemonade; for “final”, “best”, text-in-image, or production assets, use the
   gateway.
2. **Turn the request into a concrete prompt.** State subject, composition,
   lighting, style, and any text that must appear verbatim (in quotes). Ask for
   the missing choices only when they materially change the output (aspect
   ratio, transparent background, size, edit vs. new image).
3. **Choose inputs for edits.** Gateway: `-r` (up to 16 references). Lemonade:
   `--init` (one source image; `--strength` is currently ignored).
4. **Generate and verify.** Run the script, confirm the file exists and is
   non-empty (`ls -l`, or open it when the task is visual). Report the path, the
   model that produced it, and the elapsed time. Iterate with a revised prompt
   rather than starting over.
5. **Report cost honestly.** Gateway calls are paid and the usage store
   under-reports their cost; Lemonade calls are local/unmetered but occupy the
   shared GPU. See `references/gateway-api.md` § Cost.

## Prompting notes

- Be specific and visual: subject → composition/framing → lighting/mood →
  materials/style → exact text.
- For text in the image, quote it exactly and say it is the only text.
  Generated text is unreliable; regenerate rather than assume correctness.
  Prefer the gateway model for text-heavy work.
- For edits, describe what to change *and* what to preserve.
- **Gateway:** `quality: low` is a cheap way to preview composition before a
  high-quality render.
- **Lemonade:** omit `--steps`/`--cfg`/`--size` to get the model's tuned
  defaults (SDXL-Turbo ≈ 512×512, 4 steps, cfg 1.0; Z-Image-Turbo ≈ 1024×1024,
  9 steps, cfg 1.0; Qwen-Image ≈ 512×512, 20 steps, cfg 2.5). Negative prompts,
  samplers, schedulers, and guidance are silently ignored by the server, so do
  not promise them to the user.

## Lemonade backends (which GPU path each model uses)

The image models run through the `sd-cpp` recipe, and the server has **two**
prebuilt engine trees installed — `rocm` and `vulkan` — chosen **per model**,
server-side. Measured 2026-11-09 at **1024×1024**, fixed seed, model-default
steps (warm):

| Model | rocm | vulkan | Use | Note |
|---|---|---|---|---|
| SDXL-Turbo | 10.3 s | **9.1 s** | vulkan | trained at 512×512; 1024 duplicates composition |
| Flux-2-Klein-9B-GGUF | 46.1 s | **30.9 s** | vulkan | 9B, best local detail |
| Z-Image-Turbo | 160.6 s | **77.8 s** | vulkan | the 1024×1024 workhorse |
| Qwen-Image-2512-GGUF | **258.5 s** | 331.2 s | **rocm** | 20B + CPU offload; the exception |

The script does **not** pick a backend — it sends none, so each model uses
whatever is stored for it. Vulkan is the right choice for the three turbo/Flux
models; **Qwen-Image is the one model where rocm wins** (it launches with
`--offload-to-cpu`, where the HIP build beats Vulkan's).

Changing a model's backend is an admin action, not a generation parameter:

```bash
# switch (and persist) a model's backend — send the FULL option set when persisting
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"model_name":"Z-Image-Turbo","sd-cpp_backend":"vulkan",
       "width":1024,"height":1024,"steps":9,"cfg_scale":1,
       "merge_args":true,"save_options":true}' \
  "$LEMONADE_URL/load"
```

Without `"save_options": true` the switch lasts only until the model is evicted;
with it, the write is **lossy** (it persists the *load-time* option set, which
once reset Z-Image-Turbo's default size from 1024² to 512²), so always send the
whole option set. The model slot is shared — `max_models.image = 1` — so
switching evicts whatever image model was loaded.

## Pitfalls

**Gateway:**

- **The path is plural:** `/v1/images/generations`. The singular
  `/v1/images/generation` returns a 404.
- **Images arrive as base64**, in `data[i].b64_json`. Decode before writing;
  the extension follows `output_format`, not the response (there is no
  `media_type`).
- **`n` is an upper bound.** Some providers return fewer images.
- **Transparent background requires png or webp** output.
- **At most 16 reference images**, each an HTTPS URL or a data URL.
- **The usage store under-reports image calls** (zero cost, zero token counts).
  That is a gateway decode bug, not something the script can fix.

**Lemonade:**

- **The model is mandatory**; there is no default and nothing is taken from the
  environment.
- **Silently ignored parameters:** negative prompts, sampler, scheduler,
  guidance, clip_skip, eta, style_preset, and `strength` on `/images/edits`.
- **Seeds repeat by default server-side** (fixed 42); the script picks a random
  seed unless `--seed` is given. For reproducible output, always pass `--seed`.
- **`--init` is the only edit path** and `--strength` currently has no effect.
- Output defaults to `output.png` in the current directory and does not create
  parent directories; pass `-o` explicitly.
- **The server cancels anything over `global_timeout`** (900 s since
  2026-11-09, was 300 s) and answers `HTTP 500 … CURL error: Timeout was
  reached`; the render is lost, not resumed. Only Qwen-Image at 1024×1024 gets
  near it (~260 s rocm / ~330 s vulkan) — everything else finishes in under
  two minutes.
- **Slow renders are normal, not a hang:** Z-Image at 1024² is ~80 s and
  Qwen-Image ~4–6 min. Do not re-run a request that is still in flight; the
  image slot is single-occupancy and a second request queues behind it.
- **Backend choice is persisted server-side** and is *not* a script option —
  see § Lemonade backends before "fixing" a slow model.

## Timing

**Gateway:** the response has no duration (`created` is a Unix timestamp), so
`scripts/imager.py` measures wall-clock time around the `POST
/v1/images/generations` call with `time.monotonic()`. That covers network,
queueing, and provider generation, excluding local encoding and file writing.

- stderr: `wrote 1 image(s) via openrouter in 9.5s (677 tokens; …)`
- `--json`: `"elapsed_seconds": 9.53`

**Lemonade:** `scripts/lemonade.py` times the whole operation (`time.time()`)
and prints it in the final summary, e.g. `1 image(s) in 1.2s | model=…`.
Use `-q` to suppress the summary while keeping the per-image lines.

## References

- `references/gateway-api.md` — gateway endpoint, auth, request fields,
  response, errors, cost/usage behaviour.
- `references/openai-gpt-image-2.6-sunburst.md` — pricing for the gateway
  default model, cost-reporting caveats, upstream issue links.
- `scripts/lemonade.py` module docstring — verified Lemonade server facts
  (honoured vs. silently ignored parameters, seed behaviour, defaults).
