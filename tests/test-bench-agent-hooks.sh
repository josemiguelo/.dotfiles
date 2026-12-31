#!/usr/bin/env bash
# Tests loadouts/bench/.loadout/bench-agent-hooks.ts in a throwaway $HOME:
# installing into empty configs and into ones herdr-agent-hooks and others
# wrote to, keeping what's theirs, replacing outdated/duplicate entries,
# $CLAUDE_CONFIG_DIR, refusing malformed files, and what the hook runs.
# Run: tests/test-bench-agent-hooks.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/bench/.loadout/bench-agent-hooks.ts"
HERDR="$REPO/loadouts/herdr/.loadout/herdr-agent-hooks.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
unset CLAUDE_CONFIG_DIR BENCH_RUN_ID

AGY="$HOME/.gemini/config/hooks.json"
CLAUDE="$HOME/.claude/settings.json"
CODEX="$HOME/.codex/hooks.json"
CMD='[ -z "$BENCH_RUN_ID" ] || "$HOME/.local/bin/bench" agent record-run >/dev/null'

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
module() { loadout bun "$REPO/tests/run-module.ts" "$1" "$2" > "$WORK/out" 2>&1 < /dev/null; }
run() { module "$MODULE" "$1"; }
herdr() { module "$HERDR" "$1"; }
said() { grep -q "$1" "$WORK/out" && ok "$2" || bad "$2 ($(cat "$WORK/out"))"; }
reset() { rm -rf "$HOME"; mkdir -p "$(dirname "$AGY")" "$(dirname "$CLAUDE")" "$(dirname "$CODEX")"; }
all() { cat "$AGY" "$CLAUDE" "$CODEX"; }
# A config without our hook, to compare with what was there before.
without() { jq -S 'del(."bench-agent") | if .hooks.SessionStart then .hooks.SessionStart |= map(select(any(.hooks[]; .command | contains("record-run")) | not)) else . end' "$1"; }

rm -rf "$HOME"; mkdir -p "$HOME"
run check; eq $? 1 "fresh HOME: check says no"
said "Antigravity" "check names Antigravity"
said "Claude Code" "check names Claude Code"
said "Codex" "check names Codex"
run install; eq $? 0 "fresh HOME: install works"
run check; eq $? 0 "after install: check says yes"
hook="$(jq -nc --arg c "$CMD" '{type: "command", command: $c, timeout: 10}')"
eq "$(jq -c '."bench-agent"' "$AGY")" "{\"SessionStart\":[$hook]}" "agy group written"
eq "$(jq -c '.hooks.SessionStart' "$CLAUDE")" "[{\"matcher\":\"startup|resume|clear|compact\",\"hooks\":[$hook]}]" "claude entry written"
eq "$(jq -c '.hooks.SessionStart' "$CODEX")" "[{\"matcher\":\"startup|resume|clear\",\"hooks\":[$hook]}]" "codex entry written"
before="$(all)"
run install; eq $? 0 "second install works"
eq "$(all)" "$before" "and changes nothing"

# Beside herdr-agent-hooks' entries and others'.
reset
echo '{"third-party":{"Stop":[{"type":"command","command":"third-party-stop.sh"}]}}' > "$AGY"
echo '{"theme":"auto","permissions":{"allow":["Bash(ls)"]},"hooks":{"SessionStart":[{"matcher":"startup","hooks":[{"type":"command","command":"third-party-start.sh"}]}],"Stop":[{"hooks":[{"type":"command","command":"third-party-stop.sh"}]}]}}' > "$CLAUDE"
echo '{"note":"mine","hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"third-party-start.sh"}]}]}}' > "$CODEX"
herdr install; eq $? 0 "herdr-agent-hooks installs first"
for file in "$AGY" "$CLAUDE" "$CODEX"; do jq -S . "$file" > "$file.before"; done
run check; eq $? 1 "only others' hooks: check says no"
run install; eq $? 0 "install merges into them"
run check; eq $? 0 "after merge: check says yes"
for file in "$AGY" "$CLAUDE" "$CODEX"; do
  eq "$(without "$file")" "$(cat "$file.before")" "${file#"$HOME/"}: everything else is as it was"
done
eq "$(jq '.hooks.SessionStart | length' "$CLAUDE")" 3 "claude has the three entries"
eq "$(jq '.hooks.SessionStart | length' "$CODEX")" 3 "codex has the three entries"
herdr check; eq $? 0 "herdr-agent-hooks' check still says yes"
before="$(all)"
herdr install; run install
eq "$(all)" "$before" "installing both again changes nothing"

# Outdated, duplicated, and sharing an entry with somebody else's hook.
echo '{"hooks":{"SessionStart":[{"matcher":"startup","hooks":[{"type":"command","command":"third-party-start.sh"},{"type":"command","command":"bench agent record-run"}]},{"hooks":[{"type":"command","command":"\"$HOME/.local/bin/bench\" agent record-run","timeout":5}]}]}}' > "$CODEX"
echo '{"bench-agent":{"SessionStart":[]}}' > "$AGY"
run check; eq $? 1 "outdated and duplicate entries: check says no"
run install; eq $? 0 "install repairs them"
run check; eq $? 0 "after repair: check says yes"
eq "$(jq -c '[.hooks.SessionStart[] | select(any(.hooks[]; .command | contains("record-run")))] | length' "$CODEX")" 1 "duplicates collapsed to one"
eq "$(jq -c '.hooks.SessionStart[0]' "$CODEX")" '{"matcher":"startup","hooks":[{"type":"command","command":"third-party-start.sh"}]}' "the hook that shared our entry is kept"

reset; export CLAUDE_CONFIG_DIR="$WORK/custom-claude"
run install; eq $? 0 "install with CLAUDE_CONFIG_DIR works"
run check; eq $? 0 "check with CLAUDE_CONFIG_DIR passes"
eq "$(jq '.hooks.SessionStart | length' "$CLAUDE_CONFIG_DIR/settings.json")" 1 "written to CLAUDE_CONFIG_DIR"
[[ -e "$CLAUDE" ]] && bad "default ~/.claude untouched" || ok "default ~/.claude untouched"
unset CLAUDE_CONFIG_DIR

reset; echo '[1,2]' > "$CLAUDE"
run install; eq $? 1 "non-object JSON: refused"
eq "$(cat "$CLAUDE")" "[1,2]" "and left alone"
reset; echo '{"hooks":{"SessionStart":"bad"}}' > "$CODEX"
run install; eq $? 1 "non-array SessionStart: refused"
eq "$(cat "$CODEX")" '{"hooks":{"SessionStart":"bad"}}' "and left alone"

# The hook itself, as a harness runs it.
reset; run install
command="$(jq -r '.hooks.SessionStart[0].hooks[0].command' "$CLAUDE")"
out="$(echo '{}' | sh -c "$command" 2>&1)"; eq "$?$out" 0 "outside bench: does nothing, bench installed or not"
mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\necho "$*: $(cat)" > "$HOME/log"\necho noise\n' > "$HOME/.local/bin/bench"; chmod +x "$HOME/.local/bin/bench"
out="$(echo '{"session_id":"x"}' | BENCH_RUN_ID=1 sh -c "$command" 2>&1)"; eq "$?$out" 0 "in a bench run: silent"
eq "$(cat "$HOME/log")" 'agent record-run: {"session_id":"x"}' "and bench gets the hook's JSON"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
