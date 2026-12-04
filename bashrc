export LANG="en_US.UTF-8"
export EDITOR='nvim'
export RIPGREP_CONFIG_PATH=${HOME}/code/personal/mongrelionrc/ripgrep
export ASDF_DATA_DIR="${HOME}/.asdf"
export PATH="${ASDF_DATA_DIR}/shims:${PATH}"
export PATH="${HOME}/.local/bin:${PATH}"
export PATH="${HOME}/.pi/agent/bin:$PATH"
export SHELL=/usr/bin/bash

source /usr/share/doc/fzf/examples/key-bindings.bash
source /usr/share/bash-completion/completions/git

# Prompt styling
SYM="x"
PS1SYM="\[\e[0;33m\]$SYM\[\e[m\]"
PS1=" $PS1SYM "

# Set LS_COLORS os that ls can show nice colors
eval "$(dircolors -b)"

# Vi mode
set -o vi
bind -m vi-insert "\C-l.":clear-screen

# Git aliases
alias cm="git commit -v"
alias gs="git st"
alias gdf="git df"
alias gp="git pull"
alias amend="git commit --amend -C HEAD"
alias rc="git rebase --continue"
alias lg="lazygit"

alias ls="ls --color=always --block-size=M"
alias l="tree -L 1"
alias vim=nvim

# Kubernetes
alias k="kubectl"
alias kg="kubectl get"
alias kx="kubectx"
alias dr="docker run --rm -it"

# Terraform
alias t="terraform"

# color for man pages
man() {
  env LESS_TERMCAP_mb=$(printf "\e[1;31m") \
    LESS_TERMCAP_md=$(printf "\e[1;31m") \
    LESS_TERMCAP_me=$(printf "\e[0m") \
    LESS_TERMCAP_se=$(printf "\e[0m") \
    LESS_TERMCAP_so=$(printf "\e[1;44;33m") \
    LESS_TERMCAP_ue=$(printf "\e[0m") \
    LESS_TERMCAP_us=$(printf "\e[1;32m") \
    man "$@"
}

_cli_bash_autocomplete() {
  local cur opts base
  COMPREPLY=()
  cur="${COMP_WORDS[COMP_CWORD]}"
  opts=$( ${COMP_WORDS[@]:0:$COMP_CWORD} --generate-bash-completion )
  COMPREPLY=( $(compgen -W "${opts}" -- ${cur}) )
  return 0
}

function _init_gpg_ssh_agent {
  export GPG_TTY=$(tty)
  unset SSH_AGENT_PID
  export SSH_AUTH_SOCK="$(gpgconf --list-dirs agent-ssh-socket)"
  echo UPDATESTARTUPTTY | gpg-connect-agent > /dev/null
}

function venv {
  directory=".venv"
  if [ -d "$directory" ]; then
    source $directory/bin/activate
  else
    echo ".venv directory not found"
  fi
}

function harness {
  envfile="${HOME}/.env/harness"
  if [ -e "$envfile" ]; then
    source $envfile
  else
    echo "$envfile not found"
  fi
}

complete -F _cli_bash_autocomplete notes
_init_gpg_ssh_agent
fastfetch
harness
