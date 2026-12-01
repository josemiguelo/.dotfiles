#!/usr/bin/env zsh
# Tests loadouts/zsh/home/private_dot_config/zsh/plugins/workmux/workmux.plugin.zsh in
# isolation: fakes `workmux` (on PATH) and tmux-workmux-open (found via
# $HOME, which is pointed at a fixture) so this never touches your real
# worktrees or tmux state. Covers the open, add and remove/merge wrapping. Uses the
# real `gum` binary — it's just a spinner around a command, safe to
# exercise for real. Run: tests/test-workmux-plugin.zsh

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

# Fixture $HOME with a fake ~/.local/bin/tmux-workmux-open, since the plugin
# calls it by that absolute path (can't be redirected via PATH). It logs its
# invocation instead of actually touching tmux.
FIXTURE_HOME="$WORK/home"
mkdir -p "$FIXTURE_HOME/.local/bin"
OPEN_LOG="$WORK/tmux-workmux-open-calls.log"
cat > "$FIXTURE_HOME/.local/bin/tmux-workmux-open" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "$OPEN_LOG"
EOF
chmod +x "$FIXTURE_HOME/.local/bin/tmux-workmux-open"

# A fake `workmux` on PATH: logs every invocation, and for a --headless
# --json call, either prints a fake success receipt or fails, controlled by
# the WORKMUX_HANDLE / WORKMUX_FAIL env vars.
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
  echo "{\"handle\":\"\${WORKMUX_HANDLE:-fake-handle}\"}"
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
    WORKMUX_HANDLE="${WORKMUX_HANDLE:-}" WORKMUX_FAIL="${WORKMUX_FAIL:-}" OS="${OS:-}" \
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
run "" list --pr >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "list --pr" "forwards the subcommand and its args unchanged"
eq "$(cat "$OPEN_LOG" 2>/dev/null)" "" "never touches tmux-workmux-open"

### open, inside tmux: -s inserted, no bootstrap ###
echo "open, inside tmux"

: > "$WORKMUX_LOG"
: > "$OPEN_LOG"
run "fake" open wm-some-branch --continue >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "open -s wm-some-branch --continue" \
  "calls workmux open -s directly with the rest of the args"
eq "$(cat "$OPEN_LOG" 2>/dev/null)" "" "does not go through tmux-workmux-open (already attached)"

### open, outside tmux: hands off to tmux-workmux-open, forwarding everything ###
echo "open, outside tmux"

: > "$OPEN_LOG"
run "" open wm-a wm-b --continue >/dev/null 2>&1
eq "$(cat "$OPEN_LOG" 2>/dev/null)" "wm-a wm-b --continue" \
  "forwards multiple names and flags to tmux-workmux-open unchanged"

### open from a folder of worktrees: the named worktree's .workmux.yaml is passed ###
# workmux looks for a project config from the cwd, so run from all_worktrees/
# (no repo above it) it would miss wm-cfg's own file. The wrapper passes it.
echo "open, from a folder of worktrees"

WT_DIR="$WORK/all_worktrees"
mkdir -p "$WT_DIR/wm-cfg" "$WT_DIR/wm-plain"
: > "$WT_DIR/wm-cfg/.workmux.yaml"

: > "$WORKMUX_LOG"
(cd "$WT_DIR" && run "fake" open wm-cfg >/dev/null 2>&1)
eq "$(cat "$WORKMUX_LOG")" "open -s --config $WT_DIR/wm-cfg/.workmux.yaml wm-cfg" \
  "inside tmux: passes the named worktree's .workmux.yaml with --config"

: > "$OPEN_LOG"
(cd "$WT_DIR" && run "" open wm-cfg >/dev/null 2>&1)
eq "$(cat "$OPEN_LOG" 2>/dev/null)" "--config $WT_DIR/wm-cfg/.workmux.yaml wm-cfg" \
  "outside tmux: passes the same --config to tmux-workmux-open"

: > "$WORKMUX_LOG"
(cd "$WT_DIR" && run "fake" open wm-plain >/dev/null 2>&1)
eq "$(cat "$WORKMUX_LOG")" "open -s wm-plain" \
  "no .workmux.yaml in the worktree: args are unchanged"

: > "$WORKMUX_LOG"
(cd "$WT_DIR" && run "fake" open --config /other.yaml wm-cfg >/dev/null 2>&1)
eq "$(cat "$WORKMUX_LOG")" "open -s --config /other.yaml wm-cfg" \
  "an explicit --config is left alone"

### inside tmux: -s inserted, rest forwarded, no headless/spinner path ###
echo "add, inside tmux"

: > "$WORKMUX_LOG"
: > "$OPEN_LOG"
run "fake" add some-branch --agent claude >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "add -s some-branch --agent claude" \
  "calls workmux add -s directly with the rest of the args, no --headless"
eq "$(cat "$OPEN_LOG" 2>/dev/null)" "" "does not go through tmux-workmux-open (already attached)"

### outside tmux: headless creation succeeds, hands off with the right handle ###
echo "add, outside tmux, success"

: > "$WORKMUX_LOG"
: > "$OPEN_LOG"
WORKMUX_HANDLE="wm-some-branch" run "" add some-branch >/dev/null 2>&1
contains "$(cat "$WORKMUX_LOG")" "add --headless --json some-branch" \
  "creates headless first (no tmux backend needed)"
eq "$(cat "$OPEN_LOG" 2>/dev/null)" "wm-some-branch" \
  "hands off to tmux-workmux-open with the handle from workmux's own JSON"

### outside tmux: headless creation fails ###
echo "add, outside tmux, headless failure"

: > "$WORKMUX_LOG"
: > "$OPEN_LOG"
WORKMUX_FAIL=1 run "" add some-branch >/dev/null 2>&1
rc=$?
[[ "$rc" -ne 0 ]] && ok "propagates the failure's exit status" \
  || bad "propagates the failure's exit status (got 0)"
eq "$(cat "$OPEN_LOG" 2>/dev/null)" "" \
  "never hands off to tmux-workmux-open when creation failed"

### in a Rex terminal: straight to workmux, as inside tmux ###
echo "open and add, in a Rex terminal"

: > "$WORKMUX_LOG"
: > "$OPEN_LOG"
REX="block:1" run "" open wm-some-branch --continue >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "open -s wm-some-branch --continue" \
  "open: calls workmux open -s directly"

: > "$WORKMUX_LOG"
(cd "$WT_DIR" && REX="block:1" run "" open wm-cfg >/dev/null 2>&1)
eq "$(cat "$WORKMUX_LOG")" "open -s --config $WT_DIR/wm-cfg/.workmux.yaml wm-cfg" \
  "open: passes the named worktree's .workmux.yaml with --config"

: > "$WORKMUX_LOG"
REX="block:1" run "" add some-branch >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "add -s some-branch" \
  "add: calls workmux add -s directly, no --headless"
eq "$(cat "$OPEN_LOG" 2>/dev/null)" "" "neither goes through tmux-workmux-open"

### remove and merge: a session of their own in a Rex terminal on Linux ###
# Run from inside the session they remove, a Linux Rex server kills the
# terminal's process group when the session closes, mid-removal.
echo "remove and merge"

: > "$WORKMUX_LOG"
REX="block:1" OS="linux-gnu" run "" remove --force wm-a </dev/null >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "remove --force wm-a
own session" "remove in a Rex terminal on Linux: forwarded, in its own session"

: > "$WORKMUX_LOG"
# SIGINT 2, SIGQUIT 3, SIGTSTP 20: the terminal's keys that would reach only setsid.
ignores() { local m=$(( 16#$(cat "$WORK/sigign" 2>/dev/null || echo 0) )); (( m & (1 << ($1 - 1)) )); }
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

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
