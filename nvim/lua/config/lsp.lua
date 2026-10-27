-- LSP
local servers = {
  "arduino_language_server",
  "bashls",
  "pyright",
  "tflint",
  "terraformls",
  "yamlls",
  "gopls",
  "ruby_lsp",
  "dartls",
}

for _, server in ipairs(servers) do
  vim.lsp.enable(server)
end

-- Keep the LSP log from growing without bound (pyright is chatty, and this
-- file had reached 36 MB). Errors still land in the log, warnings do not.
vim.lsp.log.set_level('error')

-- Automatically format terraform files on save
vim.api.nvim_create_autocmd({"BufWritePre"}, {
  pattern = {"*.tf", "*.tfvars"},
  callback = function()
    vim.lsp.buf.format()
  end,
})

-- Automatically show diagnostics
vim.diagnostic.config({
  virtual_text = true,
  signs = true,
  update_in_insert = false,
})
