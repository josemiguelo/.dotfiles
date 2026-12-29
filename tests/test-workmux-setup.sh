#!/usr/bin/env bash
# Tests loadouts/workmux/.loadout/setup.ts: that `workmux setup` gets a
# terminal and its questions answered, what check wants afterwards, and a setup
# that fails. `workmux` is a fake, found through a fake brew-prefix.sh in a
# fixture LOADOUT_REPO, and writes into a throwaway $HOME.
# Run: tests/test-workmux-setup.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO/loadouts/workmux/.loadout/setup.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT

lib="$WORK/repo/loadouts/homebrew/home/private_dot_local/lib"
mkdir -p "$lib" "$WORK/brew/bin" "$WORK/tmp"
echo "BREW_PREFIX=$WORK/brew" > "$lib/brew-prefix.sh"
# Like workmux: asks on a terminal only, a while after it starts, then writes
# Claude's hooks and skills, and OpenCode's when its config folder is there, the
# plugin at the path in $WORK/plugin. $WORK/fails makes setup fail.
cat > "$WORK/brew/bin/workmux" <<F
#!/usr/bin/env bash
if [[ \$1 == --version ]]; then echo "workmux 9.9.9"; exit; fi
[[ -t 0 ]] || { echo "no terminal" >&2; exit 3; }
[[ ! -e "$WORK/fails" ]] || exit 5
sleep 2
for part in hooks skills; do
  printf '%s? [Y/n] ' "\$part"
  read -r -t 10 answer || { echo "no answer for \$part" >&2; exit 4; }
  [[ \$answer == y ]] || { echo "answered [\$answer]" >&2; exit 4; }
  echo "\$part" >> "$WORK/answered"
done
echo '{"command": "workmux set-window-status working"}' > "\$HOME/.claude/settings.json"
dirs=("\$HOME/.claude")
if [[ -d \$HOME/.config/opencode ]]; then
  dirs+=("\$HOME/.config/opencode")
  plugin="\$HOME/.config/opencode/\$(cat "$WORK/plugin")"
  mkdir -p "\$(dirname "\$plugin")" && echo x > "\$plugin"
fi
for dir in "\${dirs[@]}"; do
  for s in merge rebase worktree coordinator open-pr workmux; do
    mkdir -p "\$dir/skills/\$s" && echo x > "\$dir/skills/\$s/SKILL.md"
  done
done
F
printf '#!/bin/sh\nexit 0\n' > "$WORK/brew/bin/opencode"
chmod +x "$WORK/brew/bin/"*

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }

reset() { rm -rf "$WORK"/{home,answered,fails,plugin}; mkdir -p "$WORK/home/.claude"; echo '{}' > "$WORK/home/.claude/settings.json"; }
run() {
  env -u CLAUDE_CONFIG_DIR -u COPILOT_CONFIG_DIR -u OPENCODE_CONFIG_DIR -u XDG_STATE_HOME -u XDG_CONFIG_HOME \
    HOME="$WORK/home" TMPDIR="$WORK/tmp" LOADOUT_REPO="$WORK/repo" \
    loadout bun "$REPO/tests/run-module.ts" "$SCRIPT" "$@" > "$WORK/out" 2>&1 < /dev/null
}

reset; run check; eq $? 1 "not set up: check says no"

run install; eq $? 0 "install: succeeds" || cat "$WORK/out"
eq "$(tr '\n' ' ' < "$WORK/answered" 2>/dev/null)" "hooks skills " "install: workmux had a terminal and every question answered yes"
eq "$(cat "$WORK/home/.local/state/workmux-setup/version" 2>/dev/null)" "workmux 9.9.9" "install: stamps the version"
eq "$(ls "$WORK/tmp" | grep -c workmux-setup)" "0" "install: leaves no temporary folder"
eq "$(readlink "$WORK/home/.local/bin/workmux")" "$WORK/brew/bin/workmux" "install: links workmux into local bin"
run check; eq $? 0 "set up: check says yes"
rm "$WORK/home/.local/bin/workmux"
run check; eq $? 1 "missing link: check says no"
ln -s "$WORK/old-workmux" "$WORK/home/.local/bin/workmux"
run check; eq $? 1 "stale link: check says no"
run install; eq $? 0 "stale link: install succeeds"
eq "$(readlink "$WORK/home/.local/bin/workmux")" "$WORK/brew/bin/workmux" "stale link: install repairs it"
run check; eq $? 0 "repaired link: check says yes"
rm "$WORK/home/.local/bin/workmux"
echo keep > "$WORK/home/.local/bin/workmux"
run install; eq "$(( $? != 0 ))" 1 "regular file: install fails"
grep -q 'refusing to replace non-symlink' "$WORK/out" && ok "regular file: clear error" || bad "regular file: clear error"
eq "$(cat "$WORK/home/.local/bin/workmux")" keep "regular file: install preserves it"

for plugin in plugins/workmux-status.ts plugin/workmux-status.ts plugins/workmux-status/index.ts; do
  reset; mkdir -p "$WORK/home/.config/opencode"; echo "$plugin" > "$WORK/plugin"
  run install; eq $? 0 "OpenCode's plugin at $plugin: install succeeds"
done
reset; mkdir -p "$WORK/home/.config/opencode"; echo plugins/other.ts > "$WORK/plugin"
run install; grep -q 'left these out' "$WORK/out" && ok "no OpenCode plugin: install says it's missing" || bad "no OpenCode plugin: install says it's missing ($(tail -3 "$WORK/out"))"

reset; touch "$WORK/fails"; run install; eq "$(( $? != 0 ))" 1 "a failing setup: install fails"
grep -q 'workmux setup failed (exit 5)' "$WORK/out" && ok "a failing setup: with workmux's own status" || bad "a failing setup: with workmux's own status ($(tail -3 "$WORK/out"))"
[[ ! -e "$WORK/home/.local/state/workmux-setup/version" ]] && ok "a failing setup: no stamp" || bad "a failing setup: no stamp"

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
