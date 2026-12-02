# CoreX AI gateway — Images API

The host is the **GoModel** gateway (`enterpilot/gomodel`, OpenAI-compatible
Images API) forwarding to OpenRouter. Base URL: `$GW_BASE_URL` — the
gateway's `/v1` URL. There is no built-in default; `imager.py` exits with a
configuration error when the variable is unset.

## Authentication

Send this header with every request:

```
Authorization: Bearer $GW_API_KEY
```

The key comes from the environment or the nearest `.env` (the bundled script
resolves both). Never print it.

## Endpoint

```
POST $GW_BASE_URL/images/generations
Content-Type: application/json
```

The path is **plural**: the singular `/v1/images/generation` is not a route and
answers
`404 {"error":{"message":"unknown API endpoint: POST /v1/images/generation"}}`.

`GET /v1/models` lists models; image models carry
`metadata.modes: ["image_generation", "image_edit"]`. To pin the OpenRouter leg
explicitly, prefix the model id with `openrouter/`
(`openrouter/openai/gpt-image-2.6-sunburst`); the bare id resolves to it anyway
because it is the only configured provider for that model.

## Request fields

| Field | Type | Notes |
|---|---|---|
| `model` | string (required) | e.g. `openai/gpt-image-2.6-sunburst` |
| `prompt` | string (required) | text description of the desired image |
| `aspect_ratio` | enum | `1:1`, `3:2`, `2:3`, `4:3`, `3:4`, `16:9`, `9:16`, `21:9`, `auto` |
| `output_format` | enum | `png`, `jpeg`, `webp`, `gif` |
| `quality` | enum | `auto`, `low`, `medium`, `high`, `xhigh`, `max` |
| `background` | enum | `auto`, `transparent`, `opaque`; transparent requires png or webp output |
| `n` | integer 1–10 | upper bound on images; providers may return fewer, and single-image providers reject `n > 1` |
| `input_references` | array (≤16) | image-to-image references as `{"type":"image_url","image_url":{"url":"…"}}`; url is HTTPS or a base64 data URL |
| `output_compression` | integer 0–100 | for webp/jpeg; ignored for png |
| `stream` | boolean | stream partial images as SSE events |

These are the generation parameters the model accepts between its providers; an
unlisted value is rejected, and a listed one can still be refused by whichever
provider serves the call. `provider` (routing preferences) is accepted on every
request.

## Response

```json
{
  "created": 1793960569,
  "data": [{ "b64_json": "<base64 image bytes>" }],
  "usage": { "input_tokens": 0, "output_tokens": 0, "total_tokens": 896 },
  "provider": "openrouter"
}
```

Base64-decode `data[i].b64_json` and write the bytes to a file; the extension is
whatever `output_format` asked for (`png` by default). `provider` is the
gateway's stamp naming the leg that served the call.

What the gateway actually returns differs from OpenRouter's own response in two
ways, both of them losses in GoModel's typed image decode (verified against the
live gateway, 2026-11-06):

- **No `media_type`** on `data[i]`.
- **No `cost`/`cost_details`, and `input_tokens`/`output_tokens` are 0** even
  though OpenRouter reports real `prompt_tokens`/`completion_tokens` (the
  generated image tokens). See [Cost](#cost).

## Timing

The response contains **no duration**: `created` is a Unix timestamp (epoch
seconds) for when the generation was created, not how long it took. Measure
latency client-side around the HTTP call — `scripts/imager.py` does this with
`time.monotonic()` and reports `elapsed_seconds` (JSON) or `in N.Ns` (stderr).
That includes network, gateway queueing, and provider generation.

## Examples

### Text to image

```bash
curl -X POST "$GW_BASE_URL/images/generations" \
  -H "Authorization: Bearer $GW_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
  "model": "openai/gpt-image-2.6-sunburst",
  "prompt": "Editorial architectural photograph of a contemporary neighborhood storefront at blue hour, glowing warmly against the dusk. Above the entrance, a warm-white neon sign in flowing hand-bent cursive reads exactly \"OpenRouter\", the only text in the scene. Large windows reveal a cozy, lived-in interior: wood shelves styled with books and ceramics, lush trailing plants, and soft pendant lighting. Potted plants and a bicycle rest by the entrance, and golden light spills across the wet pavement in gentle reflections. Straight-on composition, realistic materials, quiet street with no people.",
  "n": 1,
  "aspect_ratio": "16:9"
}'
```

Decode and write the bytes:

```bash
curl -sS -X POST "$GW_BASE_URL/images/generations" \
  -H "Authorization: Bearer $GW_API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"openai/gpt-image-2.6-sunburst","prompt":"a neon smiley","n":1,"quality":"low","output_format":"png"}' \
  | python3 -c 'import base64,json,sys; open("out.png","wb").write(base64.b64decode(json.load(sys.stdin)["data"][0]["b64_json"]))'
```

The bundled `scripts/imager.py` does all of this, including multiple images and
reference inputs.

## Cost

**The response carries no cost, and the gateway records image calls as $0.**
The per-request figures GoModel computes live in its usage store, not in the
response body:

```bash
# one row per request, newest first (admin/dashboard key required)
curl -s "$GW_BASE_URL/admin/usage/log?endpoint=/v1/images/generations&limit=5" \
  -H "Authorization: Bearer $GW_API_KEY"
# aggregate for the caller's user path (default: last 30 days)
curl -s "$GW_BASE_URL/usage" -H "Authorization: Bearer $GW_API_KEY"
```

The cause is a decode mismatch, not missing upstream data: chat through the same
leg records `cost_source: "openrouter_credits"` with `raw_data.cost` populated,
while the image endpoint drops it. `core.Usage` (chat) has a custom unmarshaller
that sweeps unknown members into `RawUsage`; `core.ImageUsage` (images) is a
plain struct whose fields are the Responses-API names
`input_tokens`/`output_tokens`, but OpenRouter answers the images endpoint with
the chat names `prompt_tokens`/`completion_tokens`. Counts and cost are therefore
dropped at decode. Consequences:

- `/v1/usage` and the dashboard **under-report every image generation by its
  full price**.
- The fallback rate-card path cannot rescue it: with `output_tokens: 0` there is
  nothing to price at `output_image_per_mtok`, and the catalog has no
  `per_image` rate for the default model.

Workarounds until the gateway is fixed: read OpenRouter's own spend for these
calls, or set a `per_image` pricing override on the model in GoModel — flat per
returned image, so only correct for one quality/size. Upstream tracking: issue
[ENTERPILOT/GoModel#1381](https://github.com/ENTERPILOT/GoModel/issues/1381)
(per-request cost in inference responses) covers the missing response field; the
zero-cost row is a separate decode bug.

See `openai-gpt-image-2.6-sunburst.md` for the measured comparison.

## Errors

Failures return `{"error": {"code": <number>, "message": <string>}}` with the
HTTP status:

- 400 — malformed request or an unsupported parameter
- 401 — missing or invalid API key
- 402 — insufficient credits
- 403 — spend limit reached, key disabled, or access blocked
- 404 — unknown model or no provider can serve the request; also returned for
  an unknown route, with the gateway's own shape
  `{"error": {"code": null, "message": "unknown API endpoint: POST /v1/images/generation", "param": null, "type": "not_found_error"}}`
- 413 — request body too large
- 429 — rate limited; retry with backoff
- 502 — the operation failed upstream; failed generations are not billed
