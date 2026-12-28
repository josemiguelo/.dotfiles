#!/usr/bin/env bash
# Tests loadouts/herdr/.loadout/herdr-core-skill.ts in a throwaway $HOME: what
# counts as installed, that install writes the skill and links it for Claude,
# that it updates its own copy and never replaces what isn't its own.
# Run: tests/test-herdr-core-skill.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/herdr/.loadout/herdr-core-skill.ts"
SOURCE="$REPO/loadouts/herdr/.loadout/herdr-core-skill.md"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
SHARED="$HOME/.agents/skills/herdr-core"
CLAUDE="$HOME/.claude/skills/herdr-core"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" > "$WORK/out" 2>&1 < /dev/null; }
said() { grep -q "$1" "$WORK/out" && ok "$2" || bad "$2 ($(cat "$WORK/out"))"; }
exists() { [[ -e "$1" || -L "$1" ]] && echo yes || echo no; }
reset() { rm -rf "$HOME"; mkdir -p "$HOME"; }

eq "$(sed -n '1p;2p' "$SOURCE" | tr '\n' ' ')" "--- name: herdr-core " "the skill starts with its name"

reset
run check; eq $? 1 "not installed: check says no"
said "not in $SHARED" "check names the shared folder"
said "$CLAUDE isn't a link" "check names Claude's folder"
run install; eq $? 0 "install works"
cmp -s "$SHARED/SKILL.md" "$SOURCE"; eq $? 0 "the repo's skill is written"
eq "$(readlink "$CLAUDE")" "$SHARED" "Claude's is a link to it"
run check; eq $? 0 "after install: check says yes"
run install; eq $? 0 "a second install works"

echo old > "$SHARED/SKILL.md"
run check; eq $? 1 "another version: check says no"
said "another version" "and it says why"
run install; run check; eq $? 0 "install updates it"

rm "$CLAUDE"
run check; eq $? 1 "Claude's link gone: check says no"
run install; run check; eq $? 0 "install puts it back"

reset; mkdir -p "$CLAUDE"; echo mine > "$CLAUDE/SKILL.md"
run install; eq $? 1 "Claude's own folder by that name: refused"
said "move it away first" "and it says what to do"
eq "$(cat "$CLAUDE/SKILL.md") $(exists "$SHARED")" "mine no" "it's left alone and nothing is written"

reset; mkdir -p "$HOME/.agents/skills" "$WORK/package"; echo theirs > "$WORK/package/SKILL.md"; ln -s "$WORK/package" "$SHARED"
run install; eq $? 1 "a package's link by that name: refused"
eq "$(cat "$WORK/package/SKILL.md") $(exists "$CLAUDE")" "theirs no" "its file is left alone and nothing is written"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
