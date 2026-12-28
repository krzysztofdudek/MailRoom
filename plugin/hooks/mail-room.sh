#!/bin/sh
# mail-room.sh <claude|codex|copilot|cursor|antigravity> <event>
# Asks mailroom what an agent hears when it starts, and lets go after two seconds. Silent without an answer.
exec 2>/dev/null
host=$1 event=$2

# Antigravity counts an empty answer as a failed hook.
nothing() { [ "$host" = antigravity ] && echo '{}'; exit 0; }

mailroom=$(command -v mailroom)
[ -n "$mailroom" ] || mailroom=$HOME/.oma/bin/mailroom
[ -x "$mailroom" ] || mailroom=$HOME/.local/bin/mailroom
[ -x "$mailroom" ] || nothing

# A file, not a pipe: what a program left behind would hold a pipe open.
answer=$(mktemp) || nothing
trap 'rm -f "$answer"' EXIT
"$mailroom" hook "$host" "$event" </dev/null >"$answer" &
asked=$!
# macOS has no `timeout`.
(
  trap 'kill "$pause"; exit' TERM
  sleep "${MAILROOM_HOOK_SECONDS:-2}" &
  pause=$!
  wait "$pause"
  kill "$asked"
) >/dev/null &
watch=$!
wait "$asked"
ended=$?
kill "$watch"
[ "$ended" = 0 ] || nothing
words=$(cat "$answer")
case $words in '{'*'}') printf '%s\n' "$words" ;; *) nothing ;; esac
