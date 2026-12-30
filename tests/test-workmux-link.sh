#!/usr/bin/env bash
# Tests loadouts/workmux/.loadout/link.ts: links brew's workmux into
# ~/.local/bin/workmux, marks all agents declined in workmux's setup.json
# (preserving existing entries and keys), honors XDG_STATE_HOME, refuses to
# overwrite a regular file or invalid JSON, and fails if brew's binary is missing.
# Run: tests/test-workmux-link.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO/loadouts/workmux/.loadout/link.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT

lib="$WORK/repo/loadouts/homebrew/home/private_dot_local/lib"
mkdir -p "$lib" "$WORK/brew/bin"
echo "BREW_PREFIX=$WORK/brew" > "$lib/brew-prefix.sh"
printf '#!/bin/sh\nexit 0\n' > "$WORK/brew/bin/workmux"
chmod +x "$WORK/brew/bin/workmux"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }

run() {
  HOME="$WORK/home" XDG_STATE_HOME="" LOADOUT_REPO="$WORK/repo" \
    loadout bun "$REPO/tests/run-module.ts" "$SCRIPT" "$@" > "$WORK/out" 2>&1 < /dev/null
}

STATE="$WORK/home/.local/state/workmux/setup.json"

mkdir -p "$WORK/home"
run check; eq $? 1 "missing link and setup.json: check says no"
run install; eq $? 0 "install: succeeds" || cat "$WORK/out"
eq "$(readlink "$WORK/home/.local/bin/workmux")" "$WORK/brew/bin/workmux" "install: links workmux into local bin"
eq "$(jq -r '.declined | sort | join(",")' "$STATE")" "agy,claude,codex,copilot,gemini,grok,omp,opencode,pi" "install: declines all hook agents"
eq "$(jq -r '.declined_skills | sort | join(",")' "$STATE")" "claude,omp,opencode,pi" "install: declines all skill agents"
run check; eq $? 0 "linked and declined: check says yes"

# Existing setup.json with partial entries and extra keys: merge, don't clobber
printf '{"declined":["claude","future-agent"],"extra":true}\n' > "$STATE"
run check; eq $? 1 "partial setup.json: check says no"
run install; eq $? 0 "partial setup.json: install succeeds"
eq "$(jq -r '.extra' "$STATE")" "true" "merge: preserves unknown keys"
eq "$(jq -r '.declined | index("future-agent") != null' "$STATE")" "true" "merge: preserves existing declined agents"
eq "$(jq -r '.declined | index("agy") != null' "$STATE")" "true" "merge: adds missing declined agents"
eq "$(jq -r '.declined_skills | index("pi") != null' "$STATE")" "true" "merge: adds missing declined skills"
run check; eq $? 0 "merged setup.json: check says yes"

# Invalid JSON in setup.json: refused without overwriting
printf '{not json\n' > "$STATE"
run install; eq "$(( $? != 0 ))" 1 "invalid setup.json: install fails"
grep -q 'not valid JSON' "$WORK/out" && ok "invalid setup.json: clear error" || bad "invalid setup.json: clear error"
eq "$(cat "$STATE")" "{not json" "invalid setup.json: preserved"

# Custom XDG_STATE_HOME
rm -f "$STATE"
HOME="$WORK/home" XDG_STATE_HOME="$WORK/xdg-state" LOADOUT_REPO="$WORK/repo" \
  loadout bun "$REPO/tests/run-module.ts" "$SCRIPT" install > "$WORK/out" 2>&1 < /dev/null
eq $? 0 "XDG_STATE_HOME: install succeeds"
[[ -f "$WORK/xdg-state/workmux/setup.json" ]] && ok "XDG_STATE_HOME: writes setup.json there" || bad "XDG_STATE_HOME: writes setup.json there"

# Stale link repair
run install; eq $? 0 "restore default state: install succeeds"
rm "$WORK/home/.local/bin/workmux"
ln -s "$WORK/old-workmux" "$WORK/home/.local/bin/workmux"
run check; eq $? 1 "stale link: check says no"
run install; eq $? 0 "stale link: install succeeds"
eq "$(readlink "$WORK/home/.local/bin/workmux")" "$WORK/brew/bin/workmux" "stale link: repaired"
run check; eq $? 0 "repaired link: check says yes"

# Regular file at link target: refused
rm "$WORK/home/.local/bin/workmux"
echo keep > "$WORK/home/.local/bin/workmux"
run install; eq "$(( $? != 0 ))" 1 "regular file: install fails"
grep -q 'refusing to replace non-symlink' "$WORK/out" && ok "regular file: clear error" || bad "regular file: clear error"
eq "$(cat "$WORK/home/.local/bin/workmux")" keep "regular file: preserved"

# Missing brew binary: refused
rm -f "$WORK/home/.local/bin/workmux" "$WORK/brew/bin/workmux"
run install; eq "$(( $? != 0 ))" 1 "missing brew binary: install fails"
grep -q 'workmux is missing' "$WORK/out" && ok "missing brew binary: clear error" || bad "missing brew binary: clear error"

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
