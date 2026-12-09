export LANG="en_US.UTF-8"
export EDITOR='nvim'
export RIPGREP_CONFIG_PATH=${HOME}/code/personal/mongrelionrc/ripgrep
export ASDF_DATA_DIR="${HOME}/.asdf"
export PATH="${ASDF_DATA_DIR}/shims:${PATH}"
export PATH="${HOME}/.local/bin:${PATH}"
export PATH="${HOME}/.pi/agent/bin:$PATH"
export SHELL=/usr/bin/bash

# Machine-local overrides; this file is not in the repo. It is where a box says
# what kind of box it is (SSH_AGENT_MODE, see the ssh agent section below).
[ -r "$HOME/.bashrc.local" ] && . "$HOME/.bashrc.local"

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

# -------------------------------------------------------------- ssh agent plumbing
# The same bashrc runs on two machines with two different ideas about where an
# ssh agent comes from, so the choice is machine-local and declared in
# ~/.bashrc.local (sourced at the top of this file, not in the repo):
#
#   SSH_AGENT_MODE=forward  dev-01: the only agent is the one sshd forwards from
#                           the machine you ssh'd in from. gpg-agent is never
#                           consulted - this box has no local signing key on
#                           purpose, so a fallback there buys a pinentry prompt
#                           with nothing behind it, i.e. a hang.
#   SSH_AGENT_MODE=auto     laptop: gpg-agent serves the ssh-agent protocol
#                           locally, so use it, and use it as the fallback when
#                           nothing is forwarded.
#
# forward is the default, and empty/unset/unrecognised all mean forward: the safe
# direction to fail is "no agent", never "prompt for a key that is not here".
#
# A forwarded socket's path changes on every connection and sshd deletes it when
# the connection drops, but the zellij server - and every pane it already spawned
# - outlives the connection. So panes are never handed the raw path: the outer
# login shell publishes it at a fixed symlink and everyone uses the symlink.
_SSH_AGENT_LINK="$HOME/.ssh/agent.sock"
SSH_AGENT_MODE="${SSH_AGENT_MODE:-forward}"
_SSH_AGENT_GPG_ALLOWED=0
_SSH_AGENT_GPG_SOCK=""

function _agent_gpg_sock {
  gpgconf --list-dirs agent-ssh-socket 2>/dev/null
}

function _agent_alive {
  [ -n "${1:-}" ] && [ -S "$1" ]
}

# sshd's forwarded sockets all live under /tmp/ssh-*/agent.*; matching the pattern
# keeps the empty systemd ssh-agent socket (/run/user/1000/openssh_agent) from
# being mistaken for a forwarded one.
function _agent_is_forwarded {
  case "${1:-}" in
    /tmp/ssh-*/agent.*) return 0 ;;
    *)                  return 1 ;;
  esac
}

# Policy, resolved once per shell: may this machine use its own gpg-agent as an
# ssh agent at all? `auto` asks for proof - gpgconf prints the ssh socket path
# even when ssh support is off, so ask that socket whether it answers with a key.
function _agent_gpg_enabled {
  [ "$SSH_AGENT_MODE" = auto ] || return 1
  local sock
  sock="$(_agent_gpg_sock)"
  _agent_alive "$sock" || return 1
  SSH_AUTH_SOCK="$sock" ssh-add -l >/dev/null 2>&1
}

# Point SSH_AUTH_SOCK at this machine's gpg-agent, if it is allowed to have one.
# Fails otherwise, and the caller leaves the shell without an agent.
function _agent_use_gpg {
  [ "$_SSH_AGENT_GPG_ALLOWED" = 1 ] || return 1
  _agent_alive "$_SSH_AGENT_GPG_SOCK" || return 1
  export SSH_AUTH_SOCK="$_SSH_AGENT_GPG_SOCK"
}

# May an inherited SSH_AUTH_SOCK be used as-is? On a forward box only a forwarded
# socket or our own published link qualifies: a live gpg socket inherited from a
# parent (a zellij server started before this file changed, a shell that exported
# it by hand) must not quietly become the agent.
function _agent_inherited_ok {
  _agent_alive "${1:-}" || return 1
  [ "$1" = "$_SSH_AGENT_LINK" ] && return 0
  _agent_is_forwarded "$1" && return 0
  [ "$_SSH_AGENT_GPG_ALLOWED" = 1 ]
}

function _init_ssh_agent {
  unset SSH_AGENT_PID
  local _t

  case "$SSH_AGENT_MODE" in
    forward|auto) ;;
    *) printf 'bashrc: unknown SSH_AGENT_MODE=%q, using forward\n' "$SSH_AGENT_MODE" >&2
       SSH_AGENT_MODE=forward ;;
  esac
  if _agent_gpg_enabled; then
    _SSH_AGENT_GPG_ALLOWED=1
    _SSH_AGENT_GPG_SOCK="$(_agent_gpg_sock)"
  fi

  if [ -n "${ZELLIJ:-}" ]; then
    # Inside a pane: the inherited socket belongs to whoever started the zellij
    # server and goes stale on reconnect, so only the published link is trusted.
    if _agent_alive "$_SSH_AGENT_LINK"; then
      export SSH_AUTH_SOCK="$_SSH_AGENT_LINK"
    else
      _agent_use_gpg || unset SSH_AUTH_SOCK
    fi
  elif _agent_is_forwarded "${SSH_AUTH_SOCK:-}" && _agent_alive "${SSH_AUTH_SOCK:-}"; then
    # Outer login shell on a connection that forwarded an agent: publish it so the
    # panes this connection spawns or reattaches can find it again.
    if ln -sfn "$SSH_AUTH_SOCK" "$_SSH_AGENT_LINK"; then
      export SSH_AUTH_SOCK="$_SSH_AGENT_LINK"
    fi
  elif _agent_inherited_ok "${SSH_AUTH_SOCK:-}"; then
    # Nested shell, already holding an agent it is allowed to use.
    :
  else
    # Nothing usable was inherited. Prune a dead link so panes stop chasing it,
    # then take this machine's own agent, or as a last resort a link some other
    # live connection published. If neither exists the shell stays agentless: a
    # forward box must never fall back to gpg-agent.
    if [ -L "$_SSH_AGENT_LINK" ] && ! _agent_alive "$_SSH_AGENT_LINK"; then
      rm -f "$_SSH_AGENT_LINK"
    fi
    if ! _agent_use_gpg; then
      if _agent_alive "$_SSH_AGENT_LINK"; then
        export SSH_AUTH_SOCK="$_SSH_AGENT_LINK"
      else
        unset SSH_AUTH_SOCK
      fi
    fi
  fi

  # gpg/git pass their own tty, so this path was never the broken one - but keep
  # it correct and never let the outer shell's tty leak into a pane.
  _t="$(tty)"
  if [ -c "$_t" ]; then
    export GPG_TTY="$_t"
  elif [ -n "${ZELLIJ:-}" ]; then
    # A stale GPG_TTY inside a pane is usually /dev/pts/N of the outer ssh tty,
    # leaked by the zellij server. pinentry then paints directly over zellij's
    # own screen while zellij keeps reading the keyboard. Better off unset.
    unset GPG_TTY
  fi
}

# Re-resolve on every prompt so long-lived panes pick up a re-attached agent, or
# lose it when the forwarded one disappears, without needing a new shell.
function _refresh_ssh_agent {
  [ -n "${ZELLIJ:-}" ] || return 0
  if _agent_alive "$_SSH_AGENT_LINK"; then
    [ "${SSH_AUTH_SOCK:-}" = "$_SSH_AGENT_LINK" ] || export SSH_AUTH_SOCK="$_SSH_AGENT_LINK"
  elif [ "${SSH_AUTH_SOCK:-}" = "$_SSH_AGENT_LINK" ]; then
    # The forwarded agent died mid-session. On an auto box this is also the moment
    # to re-check gpg-agent: it may have come up only after this shell started.
    if [ "$_SSH_AGENT_GPG_ALLOWED" != 1 ] && _agent_gpg_enabled; then
      _SSH_AGENT_GPG_ALLOWED=1
      _SSH_AGENT_GPG_SOCK="$(_agent_gpg_sock)"
    fi
    _agent_use_gpg || unset SSH_AUTH_SOCK
  fi
  return 0
}

# PROMPT_COMMAND may already carry this line if the file is sourced twice.
case "${PROMPT_COMMAND:-}" in
  *_refresh_ssh_agent*) ;;
  *) PROMPT_COMMAND="_refresh_ssh_agent${PROMPT_COMMAND:+; $PROMPT_COMMAND}" ;;
esac

# gpg-agent keeps ONE global pinentry tty and the ssh-agent protocol never says
# which tty asked, so point it at this pane right before connecting. Only on the
# gpg path - a forwarded agent needs no pinentry.
function ssh {
  if [ "$_SSH_AGENT_GPG_ALLOWED" = 1 ] && [ "${SSH_AUTH_SOCK:-}" = "$_SSH_AGENT_GPG_SOCK" ]; then
    [ -c "${GPG_TTY:-}" ] && command gpg-connect-agent updatestartuptty /bye >/dev/null 2>&1
  fi
  command ssh "$@"
}

# Where the ssh agent is coming from, right now - handy when the same rc runs on
# a forward-only box and on a gpg box.
function sshagent {
  printf 'mode:   %s (gpg-agent allowed: %s)\n' "$SSH_AGENT_MODE" "$_SSH_AGENT_GPG_ALLOWED"
  printf 'link:   %s -> %s\n' "$_SSH_AGENT_LINK" "$(readlink "$_SSH_AGENT_LINK" 2>/dev/null || echo none)"
  printf 'socket: %s\n' "${SSH_AUTH_SOCK:-(unset)}"
  if _agent_alive "${SSH_AUTH_SOCK:-}"; then
    ssh-add -l 2>&1 | sed 's/^/keys:   /'
  else
    echo 'keys:   no agent - ssh out of here will fail'
  fi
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
harness
fastfetch
_init_ssh_agent

# bun
export BUN_INSTALL="$HOME/.bun"
export PATH="$BUN_INSTALL/bin:$PATH"
