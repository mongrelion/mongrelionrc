-- LSP
local servers = {
  "cpptools",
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
