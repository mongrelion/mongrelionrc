set -l cachyconfig /usr/share/cachyos-fish-config/cachyos-config.fish
if test -e $cachyconfig
  source $cachyconfig
end
set --erase cachyconfig

# fzf key bindings
set -l fzfkb /usr/share/fish/vendor_functions.d/fzf_key_bindings.fish
if test -e $fzfkb
  source $fzfkb
end
set --erase fzfkb

set -gx OPENSPEC_TELEMETRY 0
set -gx DO_NOT_TRACK 1
set -gx EDITOR vim
set -gx CHROME_EXECUTABLE /usr/bin/chromium
set -gx LANG en_US.UTF-8

# Machine-local overrides; this file is not in the repo. It is the fish
# counterpart of ~/.bashrc.local and is where a box says what kind of box it is
# (SSH_AGENT_MODE, see the ssh agent section below). conf.d/*.fish works too -
# fish loads those before this file.
if test -r "$HOME/.config/fish/config.local.fish"
  source "$HOME/.config/fish/config.local.fish"
end

# set -gx SSH_ASKPASS_REQUIRE prefer

# Enable these only when pinentry-qt is not available (when working remotely)
# set -gx SSH_ASKPASS "/home/carlos/.local/bin/pinentry-zellij"
# set -gx SUDO_ASKPASS "/home/carlos/.local/bin/pinentry-zellij"

# gpg-agent runs as a systemd user service and does not inherit Zellij's
# environment. Export the current session so gpg forwards it to the agent
# (as PINENTRY_USER_DATA); pinentry-zellij-env maps it back to
# ZELLIJ_SESSION_NAME for pinentry-zellij.
if set -q ZELLIJ_SESSION_NAME
  set -gx PINENTRY_USER_DATA "$ZELLIJ_SESSION_NAME"
end

# -------------------------------------------------------------- ssh agent plumbing
# The same config runs on two machines with two different ideas about where an
# ssh agent comes from, so the choice is machine-local and declared in
# ~/.config/fish/config.local.fish (sourced at the top of this file, not in the
# repo) or in a conf.d snippet, which fish loads first:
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
set -g _SSH_AGENT_LINK "$HOME/.ssh/agent.sock"
set -q SSH_AGENT_MODE; or set -g SSH_AGENT_MODE forward
set -g _SSH_AGENT_GPG_ALLOWED 0
set -g _SSH_AGENT_GPG_SOCK ""

function _agent_gpg_sock
  command -q gpgconf; and gpgconf --list-dirs agent-ssh-socket 2>/dev/null
end

function _agent_alive
  set -l sock $argv[1]
  test -n "$sock"; and test -S "$sock"
end

# bash tests [ -n "${ZELLIJ:-}" ]; `set -q` alone also accepts an empty value, so
# keep the non-empty test or a stray ZELLIJ= would look like a pane.
function _in_zellij
  set -q ZELLIJ; and test -n "$ZELLIJ"
end

# sshd's forwarded sockets all live under /tmp/ssh-*/agent.*; matching the pattern
# keeps the empty systemd ssh-agent socket (/run/user/1000/openssh_agent) from
# being mistaken for a forwarded one.
function _agent_is_forwarded
  string match -q '/tmp/ssh-*/agent.*' -- $argv[1]
end

# Policy, resolved once per shell: may this machine use its own gpg-agent as an
# ssh agent at all? `auto` asks for proof - gpgconf prints the ssh socket path
# even when ssh support is off, so ask that socket whether it answers with a key.
function _agent_gpg_enabled
  test "$SSH_AGENT_MODE" = auto; or return 1
  set -l sock (_agent_gpg_sock)
  _agent_alive "$sock"; or return 1
  env SSH_AUTH_SOCK="$sock" ssh-add -l >/dev/null 2>&1
end

# Point SSH_AUTH_SOCK at this machine's gpg-agent, if it is allowed to have one.
# Fails otherwise, and the caller leaves the shell without an agent.
function _agent_use_gpg
  test "$_SSH_AGENT_GPG_ALLOWED" = 1; or return 1
  _agent_alive "$_SSH_AGENT_GPG_SOCK"; or return 1
  set -gx SSH_AUTH_SOCK "$_SSH_AGENT_GPG_SOCK"
end

# May an inherited SSH_AUTH_SOCK be used as-is? On a forward box only a forwarded
# socket or our own published link qualifies: a live gpg socket inherited from a
# parent (a zellij server started before this file changed, a shell that exported
# it by hand) must not quietly become the agent.
function _agent_inherited_ok
  set -l sock $argv[1]
  _agent_alive "$sock"; or return 1
  test "$sock" = "$_SSH_AGENT_LINK"; and return 0
  _agent_is_forwarded "$sock"; and return 0
  test "$_SSH_AGENT_GPG_ALLOWED" = 1
end

function _init_ssh_agent
  set -e SSH_AGENT_PID

  switch "$SSH_AGENT_MODE"
    case forward auto
    case '*'
      printf 'fish: unknown SSH_AGENT_MODE=%s, using forward\n' "$SSH_AGENT_MODE" >&2
      set -g SSH_AGENT_MODE forward
  end
  if _agent_gpg_enabled
    set -g _SSH_AGENT_GPG_ALLOWED 1
    set -g _SSH_AGENT_GPG_SOCK (_agent_gpg_sock)
  end

  if _in_zellij
    # Inside a pane: the inherited socket belongs to whoever started the zellij
    # server and goes stale on reconnect, so only the published link is trusted.
    if _agent_alive "$_SSH_AGENT_LINK"
      set -gx SSH_AUTH_SOCK "$_SSH_AGENT_LINK"
    else
      _agent_use_gpg; or set -e SSH_AUTH_SOCK
    end
  else if _agent_is_forwarded "$SSH_AUTH_SOCK"; and _agent_alive "$SSH_AUTH_SOCK"
    # Outer login shell on a connection that forwarded an agent: publish it so the
    # panes this connection spawns or reattaches can find it again.
    if ln -sfn "$SSH_AUTH_SOCK" "$_SSH_AGENT_LINK"
      set -gx SSH_AUTH_SOCK "$_SSH_AGENT_LINK"
    end
  else if _agent_inherited_ok "$SSH_AUTH_SOCK"
    # Nested shell, already holding an agent it is allowed to use.
  else
    # Nothing usable was inherited. Prune a dead link so panes stop chasing it,
    # then take this machine's own agent, or as a last resort a link some other
    # live connection published. If neither exists the shell stays agentless: a
    # forward box must never fall back to gpg-agent.
    if test -L "$_SSH_AGENT_LINK"; and not _agent_alive "$_SSH_AGENT_LINK"
      rm -f "$_SSH_AGENT_LINK"
    end
    if not _agent_use_gpg
      if _agent_alive "$_SSH_AGENT_LINK"
        set -gx SSH_AUTH_SOCK "$_SSH_AGENT_LINK"
      else
        set -e SSH_AUTH_SOCK
      end
    end
  end

  # gpg/git pass their own tty, so this path was never the broken one - but keep
  # it correct and never let the outer shell's tty leak into a pane.
  set -l tty_name (tty)
  if test -c "$tty_name"
    set -gx GPG_TTY "$tty_name"
  else if _in_zellij
    # A stale GPG_TTY inside a pane is usually /dev/pts/N of the outer ssh tty,
    # leaked by the zellij server. pinentry then paints directly over zellij's
    # own screen while zellij keeps reading the keyboard. Better off unset.
    set -e GPG_TTY
  end
end

# Re-resolve on every prompt so long-lived panes pick up a re-attached agent, or
# lose it when the forwarded one disappears, without needing a new shell.
function _refresh_ssh_agent --on-event fish_prompt
  _in_zellij; or return 0
  if _agent_alive "$_SSH_AGENT_LINK"
    if test "$SSH_AUTH_SOCK" != "$_SSH_AGENT_LINK"
      set -gx SSH_AUTH_SOCK "$_SSH_AGENT_LINK"
    end
  else if test "$SSH_AUTH_SOCK" = "$_SSH_AGENT_LINK"
    # The forwarded agent died mid-session. On an auto box this is also the moment
    # to re-check gpg-agent: it may have come up only after this shell started.
    if test "$_SSH_AGENT_GPG_ALLOWED" != 1; and _agent_gpg_enabled
      set -g _SSH_AGENT_GPG_ALLOWED 1
      set -g _SSH_AGENT_GPG_SOCK (_agent_gpg_sock)
    end
    _agent_use_gpg; or set -e SSH_AUTH_SOCK
  end
  return 0
end

# gpg-agent keeps ONE global pinentry tty and the ssh-agent protocol never says
# which tty asked, so point it at this pane right before connecting. Only on the
# gpg path - a forwarded agent needs no pinentry. This replaces the old
# unconditional UPDATESTARTUPTTY dance that ran once at shell startup.
function ssh
  if test "$_SSH_AGENT_GPG_ALLOWED" = 1; and test "$SSH_AUTH_SOCK" = "$_SSH_AGENT_GPG_SOCK"
    test -c "$GPG_TTY"; and command gpg-connect-agent updatestartuptty /bye >/dev/null 2>&1
  end
  command ssh $argv
end

# Where the ssh agent is coming from, right now - handy when the same config runs
# on a forward-only box and on a gpg box.
function sshagent
  printf 'mode:   %s (gpg-agent allowed: %s)\n' "$SSH_AGENT_MODE" "$_SSH_AGENT_GPG_ALLOWED"
  set -l target (readlink "$_SSH_AGENT_LINK" 2>/dev/null; or echo none)
  printf 'link:   %s -> %s\n' "$_SSH_AGENT_LINK" "$target"
  if set -q SSH_AUTH_SOCK
    printf 'socket: %s\n' "$SSH_AUTH_SOCK"
  else
    printf 'socket: (unset)\n'
  end
  if _agent_alive "$SSH_AUTH_SOCK"
    ssh-add -l 2>&1 | sed 's/^/keys:   /'
  else
    echo 'keys:   no agent - ssh out of here will fail'
  end
end

_init_ssh_agent

fish_add_path $HOME/.local/bin
fish_add_path /home/carlos/.opencode/bin
fish_add_path $HOME/.pi/agent/bin

# Vi mode
fish_vi_key_bindings

# Aliases
alias vim nvim
alias lg "lazygit"
alias serena "uvx --from git+https://github.com/oraios/serena serena"

# asdf-vm
if test -z $ASDF_DATA_DIR
  set _asdf_shims "$HOME/.asdf/shims"
else
  set _asdf_shims "$ASDF_DATA_DIR/shims"
end

# Do not use fish_add_path (added in Fish 3.2) because it
# potentially changes the order of items in PATH
if not contains $_asdf_shims $PATH
  set -gx --prepend PATH $_asdf_shims
end
set --erase _asdf_shims
