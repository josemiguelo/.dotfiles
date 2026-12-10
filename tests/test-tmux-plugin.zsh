#!/usr/bin/env zsh
# Tests the tmux function in loadouts/zsh/home/private_dot_config/zsh/plugins/tmux/
# tmux.plugin.zsh: which commands run tmux-ensure-server first. The commands
# themselves are tmux-ensure-server.test.ts's and tmux-server-cwd.test.ts's;
# here they're the worktree's, each run by a shim like loadout's. Uses the
# real tmux binary, but on servers of its own: TMUX_TMPDIR points every socket
# into a throwaway directory (kept short: a socket path past ~100 characters
# fails), so this never touches your real server. $HOME is a fixture holding
# the two shims, so the server a bootstrap starts is rooted there.
# DOTFILES_TEST_LOADOUT names another loadout for the shims, as for the
# commands' tests (docs/testing.md).
# Run: tests/test-tmux-plugin.zsh

SCRIPT_DIR="${0:A:h}/.."
PLUGIN="$SCRIPT_DIR/loadouts/zsh/home/private_dot_config/zsh/plugins/tmux/tmux.plugin.zsh"
BIN="${SCRIPT_DIR:A}/loadouts/tmux/.loadout/bin"
WORK="$(mktemp -d)"
export TMUX_TMPDIR="$(mktemp -d /tmp/tpt.XXXX)"
unset TMUX

cleanup() {
  command tmux kill-server >/dev/null 2>&1
  command tmux -L other kill-server >/dev/null 2>&1
  rm -rf -- "${WORK:?}" "${TMUX_TMPDIR:?}"
}
trap cleanup EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1" }
bad() { fail=$((fail + 1)); echo "  FAIL - $1" }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])" }
contains() { [[ "$1" == *"$2"* ]] && ok "$3" || bad "$3 (expected to contain [$2], got [$1])" }

FIXTURE_HOME="$WORK/home"
mkdir -p "$FIXTURE_HOME/.local/bin"
LOADOUT="${DOTFILES_TEST_LOADOUT:-$HOME/.local/bin/loadout}"
for name in tmux-ensure-server tmux-server-cwd; do
  printf '#!/bin/sh\nexec %s bun %s "$@"\n' "${(q)LOADOUT:A}" "${(q):-$BIN/$name.ts}" >"$FIXTURE_HOME/.local/bin/$name"
  chmod +x "$FIXTURE_HOME/.local/bin/$name"
done
FIXTURE_HOME="${FIXTURE_HOME:A}"
PROJECT="$WORK/project"
mkdir -p "$PROJECT"
PROJECT="${PROJECT:A}"

# Sources the plugin in a fresh zsh started in $1, then runs `tmux "${@:2}"`
# through the function.
run() {
  local dir="$1"; shift
  (cd "$dir" && HOME="$FIXTURE_HOME" PATH="$FIXTURE_HOME/.local/bin:$PATH" PLUGIN="$PLUGIN" \
    zsh -fc 'source "$PLUGIN"; tmux "$@"' _ "$@")
}
sessions() { command tmux list-sessions -F '#S' 2>/dev/null | LC_ALL=C sort | tr '\n' ' ' }
server_cwd() { HOME="$FIXTURE_HOME" "$FIXTURE_HOME/.local/bin/tmux-server-cwd" }
reset() { command tmux kill-server >/dev/null 2>&1; command tmux -L other kill-server >/dev/null 2>&1 }

echo "first start"
run "$PROJECT" new -d -s a
eq "$(sessions)" "_bootstrap a " "creates _bootstrap, then the session asked for"
eq "$(server_cwd)" "$FIXTURE_HOME" "roots the server at \$HOME"
eq "$(command tmux display -p -t a '#{pane_current_path}')" "$PROJECT" "the session opens where it was asked from"
err=$(run "$PROJECT" new -d -s b 2>&1)
eq "$err" "" "a second start is quiet (no duplicate _bootstrap)"
eq "$(sessions)" "_bootstrap a b " "and adds only its own session"
reset

echo "a server running from a deleted folder"
if [[ $OSTYPE == linux* ]]; then
  gone="${WORK:A}/gone"
  mkdir -p "$gone"
  # kill-server returns before the server exits: a client that connects
  # meanwhile finds it dying ("server exited unexpectedly").
  for i in {1..20}; do command tmux ls >/dev/null 2>&1 || break; sleep 0.1; done
  (cd "$gone" && command tmux new -d -s old)
  rm -rf -- "$gone"
  err=$(run "$PROJECT" new -d -s g 2>&1)
  contains "$err" "deleted folder ($gone)" "a start warns that only a restart fixes it"
  eq "$(sessions)" "g old " "and still opens the session, with no _bootstrap"
  reset
else
  echo "  skip - the kernel's \" (deleted)\" suffix is Linux's: no warning to test on $OSTYPE"
fi

echo "commands that don't start a server"
run "$PROJECT" ls >/dev/null 2>&1
run "$PROJECT" has-session -t x >/dev/null 2>&1
run "$PROJECT" kill-server >/dev/null 2>&1
eq "$(sessions)" "" "ls, has-session and kill-server start nothing"

echo "the command past tmux's own options"
run "$PROJECT" -u new -d -s c
eq "$(server_cwd)" "$FIXTURE_HOME" "-u new is guarded"
reset
run "$PROJECT" -2 -f /dev/null new-s -d -s d
eq "$(server_cwd)" "$FIXTURE_HOME" "-2 -f file and the abbreviation new-s are guarded"
reset
run "$PROJECT" -f/dev/null start-server \; new -d -s e
eq "$(server_cwd)" "$FIXTURE_HOME" "-ffile start-server is guarded"
reset

echo "other sockets pass through"
run "$PROJECT" -L other new -d -s f
eq "$(sessions)" "" "-L other starts no default server"
eq "$(command tmux -L other list-sessions -F '#S' 2>/dev/null)" "f" "and leaves the other server alone"
reset

echo "without the scripts"
out=$(HOME="$WORK/empty" PLUGIN="$PLUGIN" zsh -fc 'source "$PLUGIN"; whence -w tmux')
eq "$out" "tmux: command" "no function without tmux-ensure-server"

echo "aliases"
out=$(HOME="$FIXTURE_HOME" PLUGIN="$PLUGIN" zsh -fc 'source "$PLUGIN"; whence -w tr; print -r -- $aliases[tmuxconf]' 2>&1)
eq "${out%%$'\n'*}" "tr: command" "tr stays the real tr (tmuxinator is txr)"
eq "${out#*$'\n'}" '$EDITOR ${XDG_CONFIG_HOME:-$HOME/.config}/tmux/tmux.conf' "tmuxconf opens tmux.conf"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
