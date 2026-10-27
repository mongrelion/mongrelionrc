-- TreeSitter
require('nvim-treesitter').install {
  "bash",
  "css",
  "dart",
  "dockerfile",
  "diff",
  "go",
  "hcl",
  "html",
  "javascript",
  "json",
  "lua",
  "markdown",
  "python",
  "ruby",
  "sql",
  "terraform",
  "toml",
  "yaml",
  "vim"
}

-- nvim-treesitter's main branch only installs parsers; nothing switches a
-- buffer over to them, so `syntax enable` was doing all the highlighting and
-- every parser above was dead weight. Start tree-sitter per buffer instead.
-- pcall() leaves filetypes without a parser (markdown, gitcommit, ...) on the
-- Vim regex engine. Very large files are skipped: parsing them on open costs
-- more than the highlighting is worth (generated .tfstate, minified json).
vim.api.nvim_create_autocmd('FileType', {
  group = vim.api.nvim_create_augroup('treesitter_start', { clear = true }),
  callback = function(args)
    local buf = args.buf
    local name = vim.api.nvim_buf_get_name(buf)
    if name ~= '' and vim.fn.getfsize(name) > 1024 * 1024 then
      return
    end
    pcall(vim.treesitter.start, buf, vim.bo[buf].filetype)
  end,
  desc = 'Start tree-sitter highlighting when a parser is available',
})
