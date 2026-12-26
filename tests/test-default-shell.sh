#!/usr/bin/env bash
# Tests loadouts/zsh/.loadout/default-shell.ts: a login shell that is PATH's
# zsh through a link counts as set (Arch's /usr/sbin is /usr/bin), and what's
# set is a path /etc/shells lists. Each case runs the script with, first on
# PATH, a link to the real zsh and fake `getent` and `sudo` (which logs its
# arguments); /etc/shells is the real one. Linux only: macOS asks dscl.
# Run: tests/test-default-shell.sh

set -u
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO/loadouts/zsh/.loadout/default-shell.ts"

if [[ "$(uname -s)" != Linux ]]; then
  echo "  skip - not Linux"
  exit 0
fi
LISTED="$(grep -E '^/.*/zsh$' /etc/shells | head -n 1)"
if [[ -z "$LISTED" ]]; then
  echo "  skip - /etc/shells lists no zsh"
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }

mkdir -p "$WORK/bin"
ln -s "$LISTED" "$WORK/bin/zsh"
printf '#!/bin/sh\necho "u:x:1000:1000::/home/u:$FAKE_SHELL"\n' >"$WORK/bin/getent"
printf '#!/bin/sh\necho "$*" >>"%s"\n' "$WORK/sudo.log" >"$WORK/bin/sudo"
chmod +x "$WORK/bin/getent" "$WORK/bin/sudo"

# run <check|install> <login shell>: prints the exit code; sudo's calls in sudo.log.
run() {
  : >"$WORK/sudo.log"
  (cd "$REPO" && PATH="$WORK/bin:$PATH" USER=u FAKE_SHELL="$2" loadout bun tests/run-module.ts "$SCRIPT" "$1" >/dev/null 2>&1)
  echo $?
}

echo "the login shell is PATH's zsh by another path"
eq "$(run check "$LISTED")" 0 "is set"
eq "$(run install "$LISTED")" 0 "installs"
eq "$(cat "$WORK/sudo.log")" "" "changes nothing"

echo "another login shell"
eq "$(run check /bin/sh)" 1 "isn't set"
run install /bin/sh >/dev/null
eq "$(cat "$WORK/sudo.log")" "usermod -s $LISTED u" "sets the zsh /etc/shells lists"

echo "a login shell that's gone, or none"
eq "$(run check /nowhere/zsh)" 1 "a missing file isn't set"
eq "$(run check "")" 1 "an empty one isn't set"

echo "a zsh /etc/shells doesn't list"
rm "$WORK/bin/zsh"
printf '#!/bin/sh\n' >"$WORK/bin/zsh"
chmod +x "$WORK/bin/zsh"
eq "$(run install /bin/sh)" 1 "fails"
eq "$(cat "$WORK/sudo.log")" "" "changes nothing"

echo
echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
