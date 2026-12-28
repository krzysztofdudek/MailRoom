# What install/up and install/off share. Not run by itself.
mark='made by Mail Room'
oma=$HOME/.oma/mail-room
program=$oma/program
system=$(uname -s)
label=dev.oma.mail-room
if [ "$system" = Darwin ]; then
  unit=$HOME/Library/LaunchAgents/$label.plist
else
  unit=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/mail-room.service
fi
# The program is installed for this home, so nothing else may point it elsewhere.
unset MAILROOM_HOME

say() { printf '%s\n' "$*"; }
refuse() { say "$*" >&2; exit 1; }
ours() { [ ! -L "$1" ] && grep -qs "$mark" "$1"; }
# A file that is there and that Mail Room did not make stays as it is.
foreign() { [ -e "$1" ] || [ -L "$1" ] || return 1; ! ours "$1"; }
installed_in() { sed -n "s/^$mark: //p" "$program/.mail-room" 2>/dev/null || true; }

drop_commands() {
  for name in mailroom mailroom-open xdg-open; do
    if ours "$1/$name"; then rm -f "$1/$name"; fi
  done
}

drop_service() {
  ours "$unit" || return 0
  if [ "$system" = Darwin ]; then
    launchctl bootout "gui/$(id -u)/$label" >/dev/null 2>&1 || true
    rm -f "$unit"
  else
    systemctl --user disable --now mail-room.service >/dev/null 2>&1 || true
    rm -f "$unit"
    systemctl --user daemon-reload >/dev/null 2>&1 || true
  fi
}
