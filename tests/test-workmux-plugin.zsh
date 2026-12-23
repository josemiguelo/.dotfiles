#!/usr/bin/env zsh
# Tests loadouts/zsh/home/private_dot_config/zsh/plugins/workmux/workmux.plugin.zsh in
# isolation: fakes `workmux` (on PATH) and workmux-run (found via $HOME, which
# is pointed at a fixture) so this never touches your real worktrees or tmux
# state. Covers the backend, open and add handed to workmux-run (whose own
# logic workmux-run.test.ts covers), and the remove/merge wrapping.
# Run: tests/test-workmux-plugin.zsh

SCRIPT_DIR="${0:A:h}/.."
PLUGIN="$SCRIPT_DIR/loadouts/zsh/home/private_dot_config/zsh/plugins/workmux/workmux.plugin.zsh"
WORK="$(mktemp -d)"

cleanup() { rm -rf -- "${WORK:?}" }
trap cleanup EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1" }
bad() { fail=$((fail + 1)); echo "  FAIL - $1" }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])" }
contains() { [[ "$1" == *"$2"* ]] && ok "$3" || bad "$3 (expected to contain [$2], got [$1])" }

# Fixture $HOME with a fake ~/.local/bin/workmux-run, since the plugin calls
# it by that absolute path (can't be redirected via PATH). It logs its
# invocation.
FIXTURE_HOME="$WORK/home"
mkdir -p "$FIXTURE_HOME/.local/bin"
RUN_LOG="$WORK/workmux-run-calls.log"
cat > "$FIXTURE_HOME/.local/bin/workmux-run" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "$RUN_LOG"
EOF
chmod +x "$FIXTURE_HOME/.local/bin/workmux-run"

# A fake `workmux` on PATH: logs every invocation, and for a --headless call
# fails when WORKMUX_FAIL is set.
FAKEBIN="$WORK/fakebin"
mkdir -p "$FAKEBIN"
WORKMUX_LOG="$WORK/workmux-calls.log"
cat > "$FAKEBIN/workmux" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "$WORKMUX_LOG"
# Whether it runs in a session of its own (setsid), for remove and merge.
if [[ "\$1" == remove || "\$1" == rm || "\$1" == merge ]]; then
  [[ "\$(ps -o sid= -p \$\$ | tr -d ' ')" == "\$\$" ]] && echo "own session" >> "$WORKMUX_LOG" || echo "shell's session" >> "$WORKMUX_LOG"
  # And the signals it ignores (/proc's SigIgn mask), in a file of their own.
  sed -n 's/^SigIgn:[[:space:]]*//p' /proc/\$\$/status > "$WORK/sigign" 2>/dev/null
fi
if [[ "\$*" == *"--headless"* ]]; then
  if [[ -n "\${WORKMUX_FAIL:-}" ]]; then
    echo "simulated headless failure" >&2
    exit 1
  fi
fi
EOF
chmod +x "$FAKEBIN/workmux"

# Sources the plugin and calls `workmux "$@"` in a fresh subshell, with
# $HOME/$PATH pointed at the fixtures above, $TMUX set to $1 and $REX_BLOCK to
# $REX (empty unless a case sets it, so running this in a Rex terminal changes
# nothing), and $OSTYPE to $OS when a case sets it.
run() {
  local tmux_val="$1"; shift
  HOME="$FIXTURE_HOME" PATH="$FAKEBIN:$PATH" PLUGIN="$PLUGIN" TMUX="$tmux_val" \
    REX_BLOCK="${REX:-}" \
    WORKMUX_FAIL="${WORKMUX_FAIL:-}" OS="${OS:-}" \
    zsh -c '
      [[ -n $OS ]] && OSTYPE=$OS
      source "$PLUGIN"
      workmux "$@"
    ' _ "$@"
}

# The backend the plugin exports with $TMUX=$1 and $REX_BLOCK=$2, starting from
# an inherited $WORKMUX_BACKEND=$3.
backend() {
  HOME="$FIXTURE_HOME" PATH="$FAKEBIN:$PATH" PLUGIN="$PLUGIN" TMUX="$1" \
    REX_BLOCK="$2" WORKMUX_BACKEND="$3" \
    zsh -c 'source "$PLUGIN"; print -r -- $WORKMUX_BACKEND'
}

### which backend ###
echo "backend"

eq "$(backend "" "" "")" "tmux" "neither tmux nor Rex (a bare kitty tab): tmux"
eq "$(backend "fake" "" "")" "tmux" "inside tmux: tmux"
eq "$(backend "" "block:1" "")" "rex" "in a Rex terminal: rex"
eq "$(backend "fake" "block:1" "rex")" "tmux" "tmux inside a Rex terminal: tmux, over an inherited rex"
eq "$(backend "" "" "rex")" "tmux" "an inherited rex outside Rex: tmux"

### other subcommands pass straight through ###
echo "passthrough for anything other than add/open"

: > "$WORKMUX_LOG"
: > "$RUN_LOG"
run "" list --pr >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "list --pr" "forwards the subcommand and its args unchanged"
eq "$(cat "$RUN_LOG")" "" "never starts workmux-run"

### open and add: handed to workmux-run ###
echo "open and add, handed to workmux-run"

for tmux_val in "" fake; do
  : > "$WORKMUX_LOG"
  : > "$RUN_LOG"
  run "$tmux_val" open wm-a wm-b --continue >/dev/null 2>&1
  eq "$(cat "$RUN_LOG")" "open wm-a wm-b --continue" "[TMUX=$tmux_val] open: workmux-run gets it all, unchanged"
  eq "$(cat "$WORKMUX_LOG")" "" "[TMUX=$tmux_val] open: the shell doesn't call workmux"

  : > "$RUN_LOG"
  run "$tmux_val" add some-branch --agent claude >/dev/null 2>&1
  eq "$(cat "$RUN_LOG")" "add some-branch --agent claude" "[TMUX=$tmux_val] add: workmux-run gets it all, unchanged"
done

### remove and merge: a session of their own in a Rex terminal on Linux ###
# Run from inside the session they remove, a Linux Rex server kills the
# terminal's process group when the session closes, mid-removal.
echo "remove and merge"

# SIGINT 2, SIGQUIT 3, SIGTSTP 20: the terminal's keys that would reach only setsid.
ignores() { local m=$(( 16#$(cat "$WORK/sigign" 2>/dev/null || echo 0) )); (( m & (1 << ($1 - 1)) )); }
# The Linux branch runs GNU env's --ignore-signal and setsid: only a real
# Linux has them, whatever $OSTYPE says.
if [[ "$(uname -s)" == Linux ]]; then
  : > "$WORKMUX_LOG"
  REX="block:1" OS="linux-gnu" run "" remove --force wm-a </dev/null >/dev/null 2>&1
  eq "$(cat "$WORKMUX_LOG")" "remove --force wm-a
own session" "remove in a Rex terminal on Linux: forwarded, in its own session"

  : > "$WORKMUX_LOG"
  ignores 2 && ignores 3 && ignores 20 && ok "remove in Rex on Linux: ignores Ctrl-C, Ctrl-\\ and Ctrl-Z" \
    || bad "remove in Rex on Linux: ignores Ctrl-C, Ctrl-\\ and Ctrl-Z (SigIgn $(cat "$WORK/sigign" 2>/dev/null))"

  : > "$WORKMUX_LOG"
  REX="block:1" OS="linux-gnu" run "" rm wm-a </dev/null >/dev/null 2>&1
  eq "$(cat "$WORKMUX_LOG")" "rm wm-a
own session" "rm, the same"

  : > "$WORKMUX_LOG"
  REX="block:1" OS="linux-gnu" run "" merge wm-a </dev/null >/dev/null 2>&1
  eq "$(cat "$WORKMUX_LOG")" "merge wm-a
own session" "merge, the same"

  : > "$WORKMUX_LOG"
  REX="block:1" OS="linux-gnu" WORKMUX_FAIL=1 run "" remove --headless wm-a </dev/null >/dev/null 2>&1
  rc=$?
  [[ "$rc" -ne 0 ]] && ok "its own session still returns workmux's failure" \
    || bad "its own session still returns workmux's failure (got 0)"
else
  echo "  skip - remove, rm and merge in a Rex terminal on Linux: they need GNU env and setsid, which $(uname -s) lacks"
fi

: > "$WORKMUX_LOG"
REX="block:1" OS="darwin25.0" run "" remove wm-a </dev/null >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "remove wm-a
shell's session" "remove in a Rex terminal on macOS: the shell's session"

: > "$WORKMUX_LOG"
REX="block:1" OS="linux-gnu" run "fake" remove wm-a </dev/null >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "remove wm-a
shell's session" "remove in tmux inside a Rex terminal: the shell's session"

: > "$WORKMUX_LOG"
OS="linux-gnu" run "" remove wm-a </dev/null >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "remove wm-a
shell's session" "remove outside Rex: the shell's session"
ignores 2 && bad "remove outside Rex: Ctrl-C still reaches it (SigIgn $(cat "$WORK/sigign"))" \
  || ok "remove outside Rex: Ctrl-C still reaches it"

### remove and merge in a Herdr terminal: workmux-run closes the spaces ###
# mux-which (the herdr loadout's, found via $HOME) says which multiplexer the
# terminal is in; only "herdr" sends them through workmux-run.
echo "remove and merge in a Herdr terminal"

cat > "$FIXTURE_HOME/.local/bin/mux-which" <<'MUXEOF'
#!/usr/bin/env bash
[[ -n "${FAKE_MUX:-}" ]] || exit 1
echo "$FAKE_MUX"
MUXEOF
chmod +x "$FIXTURE_HOME/.local/bin/mux-which"

for sub in remove rm merge; do
  : > "$WORKMUX_LOG"
  : > "$RUN_LOG"
  FAKE_MUX=herdr run "" $sub wm-a --force </dev/null >/dev/null 2>&1
  eq "$(cat "$RUN_LOG")" "$sub wm-a --force" "$sub in Herdr: workmux-run gets it all, unchanged"
  eq "$(cat "$WORKMUX_LOG")" "" "$sub in Herdr: the shell doesn't call workmux itself"
done

for mux in tmux rex ""; do
  : > "$WORKMUX_LOG"
  : > "$RUN_LOG"
  FAKE_MUX=$mux run "" remove wm-a </dev/null >/dev/null 2>&1
  eq "$(cat "$RUN_LOG")" "" "remove with mux-which saying '$mux': not through workmux-run"
  contains "$(cat "$WORKMUX_LOG")" "remove wm-a" "remove with mux-which saying '$mux': workmux, as before"
done

rm "$FIXTURE_HOME/.local/bin/mux-which"
: > "$WORKMUX_LOG"
: > "$RUN_LOG"
FAKE_MUX=herdr run "" remove wm-a </dev/null >/dev/null 2>&1
eq "$(cat "$RUN_LOG")" "" "no mux-which (no herdr loadout): not through workmux-run"
contains "$(cat "$WORKMUX_LOG")" "remove wm-a" "no mux-which: workmux, as before"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
