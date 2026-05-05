import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

const BASE_URL = "https://gateway.example.invalid/v1";

function cost(metadata) {
  return {
    input: metadata.pricing?.input_per_mtok ?? 0,
    output: metadata.pricing?.output_per_mtok ?? 0,
    cacheRead: metadata.princing?.cached_input_per_mtok ?? 0,
    cacheWrite: metadata.princing?.cached_output_per_mtok ?? 0
  };
}

function contextWindow(model) {
  if (model.metadata.context_window) {
    return model.metadata.context_window;
  }

  switch (true) {
    case /^corex\/qwen3.6-35b-a3b/.test(model.id):
      return 256000;
    case /corex\/qwen3.5-122b-a10b/.test(model.id):
      return 128000;
    case /deepseek-v4-flash/.test(model.id):
      return 1000000;
    case /glm-5$/.test(model.id):
      return 200000;
    default:
      return model.metadata.context_window;
  }
}

export default async function (pi: ExtensionAPI) {
  const res = await fetch(`${BASE_URL}/models`);
  const payload = await res.json();
  const models = payload.data.map((model) => {
    const meta = model.metadata;

    const config = {
      id: model.id,
      name: meta.display_name,
      reasoning: true,
      contextWindow: contextWindow(model),
      input: ["text", "image"],
      cost: cost(meta)
    };

    if (model.id.match("corex/qwen")) {
      config.compat = {
        thinkingFormat: "qwen-chat-template"
      }
    }

    if (model.id.match("deepseek")) {
      config.compat = {
        thinkingFormat: "deepseek",
        supportsDeveloperRole: false,
        reasoningEffortMap: {
          // pi:       "minimal" | "low" | "medium" | "high" | "xhigh"
          // deepseek: `low`, `medium`, `high`, `xhigh`, `max`
          minimal: "low",
          low: "medium",
          medium: "high",
          high: "xhigh",
          xhigh: "max"
        }
      }
    }

    return config;
  });


	pi.registerProvider("corex", {
		baseUrl: BASE_URL,
		apiKey: "empty",
		api: "openai-completions",
    models: models
	});
}
