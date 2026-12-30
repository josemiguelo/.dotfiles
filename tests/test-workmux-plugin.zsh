#!/usr/bin/env zsh
# Tests loadouts/zsh/home/private_dot_config/zsh/plugins/workmux/workmux.plugin.zsh in
# isolation: fakes `workmux` (on PATH) and workmux-run (found via $HOME, pointed
# at a fixture). Covers subcommand dispatch and ensures WORKMUX_BACKEND isn't set.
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

FIXTURE_HOME="$WORK/home"
mkdir -p "$FIXTURE_HOME/.local/bin"
RUN_LOG="$WORK/workmux-run-calls.log"
cat > "$FIXTURE_HOME/.local/bin/workmux-run" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "$RUN_LOG"
EOF
chmod +x "$FIXTURE_HOME/.local/bin/workmux-run"

FAKEBIN="$WORK/fakebin"
mkdir -p "$FAKEBIN"
WORKMUX_LOG="$WORK/workmux-calls.log"
cat > "$FAKEBIN/workmux" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "$WORKMUX_LOG"
EOF
chmod +x "$FAKEBIN/workmux"

run() {
  HOME="$FIXTURE_HOME" PATH="$FAKEBIN:$PATH" PLUGIN="$PLUGIN" \
    zsh -c '
      source "$PLUGIN"
      workmux "$@"
    ' _ "$@"
}

echo "no WORKMUX_BACKEND exported"
val=$(env -u WORKMUX_BACKEND HOME="$FIXTURE_HOME" PATH="$FAKEBIN:$PATH" PLUGIN="$PLUGIN" \
  zsh -c 'source "$PLUGIN"; print -r -- "${WORKMUX_BACKEND-unset}"')
eq "$val" "unset" "does not export WORKMUX_BACKEND"

echo "passthrough for other subcommands"
: > "$WORKMUX_LOG"
: > "$RUN_LOG"
run list --pr >/dev/null 2>&1
eq "$(cat "$WORKMUX_LOG")" "list --pr" "forwards other subcommands unchanged"
eq "$(cat "$RUN_LOG")" "" "never starts workmux-run"

echo "open, add, remove, rm, merge go to workmux-run"
for sub in open add remove rm merge; do
  : > "$WORKMUX_LOG"
  : > "$RUN_LOG"
  run "$sub" wm-a --flag >/dev/null 2>&1
  eq "$(cat "$RUN_LOG")" "$sub wm-a --flag" "$sub: handed to workmux-run unchanged"
  eq "$(cat "$WORKMUX_LOG")" "" "$sub: shell doesn't call workmux directly"
done

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
