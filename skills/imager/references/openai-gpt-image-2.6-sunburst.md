# openai/gpt-image-2.6-sunburst

Default image model on the CoreX AI gateway. OpenRouter page:
https://openrouter.ai/openai/gpt-image-2.6-sunburst

The gateway exposes it as `openai/gpt-image-2.6-sunburst`, resolved to the
OpenRouter leg (the only configured provider that serves it). Prefix as
`openrouter/openai/gpt-image-2.6-sunburst` to pin that leg explicitly.

## Pricing

Standard-variant prices for `openai/gpt-image-2.6-sunburst`, per provider, in
the unit each provider bills (tokens, images, seconds of video, or characters
of audio). Pay-as-you-go with no markup on the provider's price.

- OpenAI: $8/M tokens input, $30/M tokens image output (plus 4 more; see the
  model page for the full price list)

Full price table, including other variants and per-request charges:
https://openrouter.ai/openai/gpt-image-2.6-sunburst
How OpenRouter prices requests: https://openrouter.ai/pricing

The gateway's own catalog lists `input_per_mtok: 5` and
`output_image_per_mtok: 30` for this model, with no `per_image` rate.

## Cost reporting (measured 2026-11-06)

Measured on GoModel 0.2.1 (`enterpilot/gomodel`), one `quality: low`,
1024×1024 generation:

| | OpenRouter (raw upstream, via `/p/openrouter/images/generations`) | GoModel usage row |
|---|---|---|
| cost | `usage.cost: 0.01998` (+ `cost_details`) | `total_cost: 0` |
| source | — | `cost_source: "model_pricing"` |
| tokens | `prompt_tokens: 12`, `completion_tokens: 664` (image tokens) | `input_tokens: 0`, `output_tokens: 0`, `total_tokens: 676` |
| raw data | — | `{"images": 1}` |
| caveat | — | `provider returned no token usage; set a per_image price to cost this model` |

Chat through the same leg records `cost_source: "openrouter_credits"` with
`raw_data.cost` populated, so the loss is specific to the image endpoint (see
`gateway-api.md` § Cost for the decode explanation).

Implication: `/v1/usage` and the dashboard under-report every generation by its
full price; the per-image cost can only be recovered from OpenRouter's own
spend or a flat `per_image` override (correct for one quality/size only).
Upstream issue: [ENTERPILOT/GoModel#1381](https://github.com/ENTERPILOT/GoModel/issues/1381).
