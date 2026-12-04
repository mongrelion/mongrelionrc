require('config.treesitter')
require('config.lsp')
require('config.telescope')
require('config.minuet')

-- Any configuration that doesn't deserve its own config file goes here
require('mason').setup {
  ensure_installed = {
    'tsc',
    'bash-language-server',
    'pyright',
    'tflint',
    'terraform-ls',
    'yaml-language-server',
    'gopls',
    'ruby-lsp',
  },
}
require('Comment').setup()
--require("CopilotChat").setup()
