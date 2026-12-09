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
set -gx SSH_AUTH_SOCK "$(gpgconf --list-dirs agent-ssh-socket)"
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

# The ssh-agent protocol cannot carry environment, so for ssh-triggered
# pinentry gpg-agent relies on its startup environment. Keep it in sync with
# the Zellij session this shell runs in.
if status is-interactive; and set -q ZELLIJ_SESSION_NAME; and command -q gpg-connect-agent
  gpg-connect-agent 'UPDATESTARTUPTTY' /bye >/dev/null 2>&1
end

# opencode
fish_add_path /home/carlos/.opencode/bin

# Vi mode
fish_vi_key_bindings

# Aliases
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
