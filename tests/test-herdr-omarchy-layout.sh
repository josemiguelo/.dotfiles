#!/usr/bin/env bash
# Tests loadouts/herdr/.loadout/herdr-omarchy-layout.ts and its updates source
# (outdated-herdr-omarchy-layout.ts), in a throwaway $HOME, against a local repo
# the GitHub url is redirected to and a fake herdr-app: it clones and installs,
# shows the layout the first time only, and new commits are an update.
# Run: tests/test-herdr-omarchy-layout.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULES="$REPO/loadouts/herdr/.loadout"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
unset HERDR_APP_HOME
export LOADOUT_REPO="$REPO" GIT_CONFIG_GLOBAL="$WORK/gitconfig" GIT_CONFIG_NOSYSTEM=1 PATH="$WORK/bin:$PATH"
git config --global user.name test
git config --global user.email test@example.com
FORK="$WORK/fork"
git config --global url."$FORK".insteadOf "https://github.com/josemiguelo/herdr-omarchy.git"
export HOME="$WORK/home" LOG="$WORK/log"
APP="$HOME/.config/herdr-app"
DIR="$HOME/Repos/gh/josemiguelo/herdr-omarchy"
mkdir -p "$APP" "$WORK/bin" "$FORK/scripts"

# The repo: an installer that copies one file, with --check as the real one's.
cat > "$FORK/scripts/install.mjs" <<'JS'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
const from = new URL('../layout.json', import.meta.url), dir = `${process.env.HOME}/.config/herdr-app/layouts`, to = `${dir}/omarchy.json`;
const same = existsSync(to) && readFileSync(to, 'utf8') === readFileSync(from, 'utf8');
if (process.argv.includes('--check')) process.exit(same ? 0 : 1);
mkdirSync(dir, { recursive: true });
copyFileSync(from, to);
JS
echo '{"v":1}' > "$FORK/layout.json"
git init -q -b main "$FORK" && git -C "$FORK" add . && git -C "$FORK" commit -q -m one
cat > "$WORK/bin/herdr-app" <<'SH'
#!/bin/sh
[ -e "$HOME/closed" ] && exit 1
[ "$1" = status ] || echo "$*" >> "$LOG"
SH
chmod +x "$WORK/bin/herdr-app"; : > "$LOG"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1]; $(cat "$WORK/out"))"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULES/$1.ts" "$2" > "$WORK/out" 2>&1 < /dev/null; }
layout() { run herdr-omarchy-layout "$1"; }
updates() { run outdated-herdr-omarchy-layout "$1"; }

layout check; eq $? 1 "not cloned: check says no"
updates listOutdated; eq "$?$(cat "$WORK/out")" 0 "and nothing is outdated"

touch "$HOME/closed"
layout install; eq $? 1 "Herdr closed the first time: install fails"
grep -q "isn't open" "$WORK/out" && ok "and says to open it" || bad "and says to open it ($(cat "$WORK/out"))"
[[ -e $APP/layouts/omarchy.json ]] && bad "it installed something" || ok "with nothing installed"
rm "$HOME/closed"

layout install; eq $? 0 "Herdr open: install works"
eq "$(git -C "$DIR/all_worktrees/main" rev-parse --abbrev-ref '@{upstream}')" origin/main "the clone's worktree tracks origin"
eq "$(cat "$APP/layouts/omarchy.json")" '{"v":1}' "the layout is installed"
eq "$(cat "$LOG")" "do layout.switch --name omarchy" "and shown"
layout check; eq $? 0 "after install: check says yes"

echo '{"v":0}' > "$APP/layouts/omarchy.json"
layout check; eq $? 1 "an old copy in Herdr: check says no"
touch "$HOME/closed"
layout install; eq $? 0 "install works again, with Herdr closed"
rm "$HOME/closed"
eq "$(wc -l < "$LOG" | tr -d ' ')" 1 "and doesn't show the layout again"

echo '{"v":2}' > "$FORK/layout.json" && git -C "$FORK" commit -qam two
layout check; eq $? 0 "a new commit isn't check's to say"
updates listOutdated; grep -q '^herdr-omarchy .*1 commit(s) behind' "$WORK/out" && ok "it's an update" || bad "it's an update ($(cat "$WORK/out"))"
updates update; eq $? 0 "update works"
eq "$(cat "$APP/layouts/omarchy.json")" '{"v":2}' "and installs what came"
updates listOutdated; eq "$(cat "$WORK/out")" "" "then nothing is outdated"

git -C "$DIR/all_worktrees/main" commit -q --allow-empty -m mine
echo '{"v":3}' > "$FORK/layout.json" && git -C "$FORK" commit -qam three
updates update; [[ $? -ne 0 ]] && ok "commits of its own beside new ones: update fails" || bad "update overwrote its own commits"
eq "$(git -C "$DIR/all_worktrees/main" log -1 --format=%s)" mine "and keeps them"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
