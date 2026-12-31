#!/usr/bin/env bash
# Tests loadouts/bench/.loadout/bench-install.ts and its updates source
# (outdated-bench.ts), in a throwaway $HOME, against a local bare repo the
# GitHub url is redirected to, whose build script writes a small build/bench:
# it clones, builds and links, repairs what's off, and new commits are an update.
# Run: tests/test-bench-install.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULES="$REPO/loadouts/bench/.loadout"
BUN="$(mise which bun 2>/dev/null || command -v bun)" # before $HOME changes: a mise shim needs the real one
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export LOADOUT_REPO="$REPO" GIT_CONFIG_GLOBAL="$WORK/gitconfig" GIT_CONFIG_NOSYSTEM=1 HOME="$WORK/home"
mkdir -p "$HOME"
git config --global user.name test
git config --global user.email test@example.com
# The build runs on mise's bun (`mise which bun`); this home has no mise, so a
# stub answers with the real bun.
mkdir -p "$WORK/bin"
printf '#!/bin/sh\n[ "$1 $2" = "which bun" ] && echo %s\n' "$BUN" > "$WORK/bin/mise"
chmod +x "$WORK/bin/mise"
# Ahead of everything, as loadout's own `bun` is in a script: a build that runs
# `bun` again must still get mise's.
mkdir -p "$WORK/shadow"
printf '#!/bin/sh\necho "loadout bun" >&2\nexit 99\n' > "$WORK/shadow/bun"
chmod +x "$WORK/shadow/bun"
export PATH="$WORK/shadow:$WORK/bin:$PATH"
URL="https://github.com/josemiguelo/bench.git"
PUSH="git@github.com:josemiguelo/bench.git"
git config --global url."$WORK/origin.git".insteadOf "$URL"
CLONE="$HOME/Repos/gh/josemiguelo/bench"
DIR="$CLONE/all_worktrees/main"
LINK="$HOME/.local/bin/bench"

# The repo: `bun run build` makes a build/bench that prints the version file.
SRC="$WORK/src"
mkdir -p "$SRC"
echo '{"name":"bench","private":true,"scripts":{"build":"bun build.ts"}}' > "$SRC/package.json"
cat > "$SRC/build.ts" <<'TS'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("build", { recursive: true });
writeFileSync("build/bench", `#!/bin/sh\necho ${readFileSync("version", "utf8").trim()}\n`);
chmodSync("build/bench", 0o755);
TS
printf 'build/\nnode_modules/\nbun.lock\n' > "$SRC/.gitignore"
echo one > "$SRC/version"
git init -q -b main "$SRC" && git -C "$SRC" add . && git -C "$SRC" commit -q -m one
git clone -q --bare "$SRC" "$WORK/origin.git"
commit() { echo "$1" > "$SRC/version" && git -C "$SRC" commit -qam "$1" && git -C "$SRC" push -q "$WORK/origin.git" main; }

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1]; $(cat "$WORK/out"))"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULES/$1.ts" "$2" > "$WORK/out" 2>&1 < /dev/null; }
bench() { run bench-install "$1"; }
updates() { run outdated-bench "$1"; }

bench check; eq $? 1 "not cloned: check says no"
updates listOutdated; eq "$?$(cat "$WORK/out")" 0 "and nothing is outdated"

bench install; eq $? 0 "install works"
bench check; eq $? 0 "after install: check says yes"
eq "$(git -C "$CLONE" rev-parse --is-bare-repository)" true "the clone is bare"
eq "$(git -C "$CLONE" config remote.origin.url) $(git -C "$CLONE" config remote.origin.pushurl)" "$URL $PUSH" "fetched over https, pushed over ssh"
eq "$(git -C "$DIR" rev-parse --abbrev-ref '@{upstream}')" origin/main "its worktree tracks origin"
eq "$(readlink "$LINK")" "$DIR/build/bench" "the link names the build"
eq "$("$LINK")" one "and it runs"
bench install; eq $? 0 "second install works"
bench check; eq $? 0 "and check still says yes"

rm "$LINK"; echo old > "$LINK"
bench check; eq $? 1 "a file in the link's place: check says no"
bench install; eq "$?$("$LINK")" 0one "install replaces it"
rm "$LINK"; ln -s "$WORK/gone" "$LINK"
bench check; eq $? 1 "a dangling link: check says no"
bench install; eq "$?$("$LINK")" 0one "install replaces it"
rm -r "$DIR/build"
bench check; eq $? 1 "no build: check says no"
bench install; eq "$?$("$LINK")" 0one "install builds it"
git -C "$CLONE" config remote.origin.pushurl "$URL"
bench check; eq $? 1 "another push url: check says no"
bench install; eq "$?$(git -C "$CLONE" config remote.origin.pushurl)" "0$PUSH" "install sets it"
rm -rf "$DIR"
bench check; eq $? 1 "no worktree: check says no"
bench install; eq "$?$("$LINK")" 0one "install adds it and builds"

commit two
bench check; eq $? 0 "a new commit isn't check's to say"
updates listOutdated; grep -q '^bench .*1 commit(s) behind' "$WORK/out" && ok "it's an update" || bad "it's an update ($(cat "$WORK/out"))"
updates update; eq "$?$("$LINK")" 0two "update builds what came"
updates listOutdated; eq "$(cat "$WORK/out")" "" "then nothing is outdated"

git -C "$DIR" commit -q --allow-empty -m mine
commit three
updates update; [[ $? -ne 0 ]] && ok "commits of its own beside new ones: update fails" || bad "update overwrote its own commits"
eq "$(git -C "$DIR" log -1 --format=%s)" mine "and keeps them"

echo '{"name":"bench","private":true,"scripts":{"build":"exit 3"}}' > "$DIR/package.json"
bench install; [[ $? -ne 0 ]] && ok "a build that fails: install fails" || bad "install hid a failed build"
eq "$("$LINK")" two "and the last build stays linked"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
