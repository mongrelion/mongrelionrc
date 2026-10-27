-- AI code completion: Copilot-style ghost text, powered by our own LLM.
--
-- The gateway serves a single Qwen model that carries the FIM control tokens
-- in its vocabulary, so we drive real fill-in-the-middle completion against
-- /v1/completions. Two quirks of that server shaped this config:
--
--   * It is not an infill server: the OpenAI `suffix` field is accepted and
--     silently ignored, so the <|fim_prefix|>/<|fim_suffix|>/<|fim_middle|>
--     frame has to be assembled by hand in `template.prompt`.
--   * There is no KV-cache reuse while typing (any edit invalidates the
--     prompt), so every request re-processes the whole context. That makes
--     `context_window` and `max_tokens` the latency dials: measured on the
--     gateway, roughly 0.5 ms per prompt token (~2000 tok/s prefill) plus
--     12 ms per generated token (~80 tok/s decode).
require('minuet').setup {
  provider = 'openai_fim_compatible',

  -- The server ignores `n`, and in FIM mode every completion item is a
  -- separate request. One is enough.
  n_completions = 1,

  -- Characters of context around the cursor (not tokens). 1500 chars is
  -- roughly 690 tokens, i.e. ~0.5s of prompt processing per suggestion.
  -- Raise for more file awareness, lower for a snappier feel.
  context_window = 1500,
  context_ratio = 0.75,

  -- Typing is debounced, then rate limited: each request is a full prefill.
  debounce = 350,
  throttle = 1000,
  -- Suggestions only appear once the request finishes. curl's --max-time
  -- hands back whatever arrived, so a short timeout degrades into a partial
  -- suggestion instead of hanging.
  request_timeout = 4,

  -- Ghost text frontend. There is no cmp/blink here, so this is standalone:
  -- no completion engine is needed for it to work.
  virtualtext = {
    -- Every filetype, minus the ones below: minuet does not guard on buftype
    -- itself, and `enable_predicates` only applies to the cmp/blink
    -- frontends, so a terminal or a picker prompt would otherwise fire
    -- completion requests on every keystroke.
    auto_trigger_ft = { '*' },
    auto_trigger_ignore_ft = {
      'terminal', 'TelescopePrompt', 'neo-tree', 'mason', 'help', 'qf',
      'gitcommit', 'gitrebase', 'markdown', 'text',
    },
    keymap = {
      -- <C-l> is free in insert mode, unlike <Tab> (indentation) or <C-k>
      -- (quit, mapped in keybindings.lua).
      accept = '<C-l>',
      accept_line = '<A-l>',
      -- "A-z 2 CR" accepts 2 lines
      accept_n_lines = '<A-z>',
      next = '<A-]>',
      prev = '<A-[>',
      dismiss = '<A-e>',
    },
  },

  provider_options = {
    openai_fim_compatible = {
      -- The gateway needs no auth, but minuet requires a non-empty key and
      -- only accepts an env var name or a function, never a literal.
      api_key = function() return 'unused' end,
      name = 'Gateway',
      end_point = 'https://gateway.example.invalid/v1/completions',
      model = 'gateway-qwen3.8-flash-next',
      stream = true,
      template = {
        prompt = function(lines_before, lines_after)
          return '<|fim_prefix|>' .. lines_before
            .. '<|fim_suffix|>' .. lines_after
            .. '<|fim_middle|>'
        end,
        -- Would be sent as `suffix` and ignored; skip it.
        suffix = false,
      },
      optional = {
        -- ~550 ms of generation. The model stops on its own when the
        -- completion is done, so this only caps rambling; 32 tokens tends to
        -- truncate mid-expression, 64 costs another ~200 ms of wall time.
        max_tokens = 48,
        -- Greedy: the server's default and the fastest path (it enables
        -- speculative decoding there), and it keeps suggestions stable.
        temperature = 0,
        top_p = 0.9,
      },
    },
  },
}
