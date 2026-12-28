#!/usr/bin/env bash
# Tests loadouts/codex/.loadout/codex-settings.ts in a throwaway $HOME: what
# counts as set, that install keeps every other key and comment, and that it
# refuses invalid TOML or a non-table features key. Run: tests/test-codex-settings.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/codex/.loadout/codex-settings.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
SETTINGS="$HOME/.codex/config.toml"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" > "$WORK/out" 2>&1 < /dev/null; }
toml_json() { loadout bun -e "console.log(JSON.stringify(Bun.TOML.parse(await Bun.file(process.argv[1]).text())))" "$SETTINGS"; }
reset() { rm -rf "$HOME"; mkdir -p "$HOME"; }

reset
run check; eq $? 1 "no file: check says no"
run install; eq $? 0 "no file: install works"
eq "$(toml_json)" '{"features":{"hooks":true}}' "no file: install writes features.hooks"
run check; eq $? 0 "after install: check says yes"
run install; eq $? 0 "second install is a no-op"

reset; mkdir -p "$HOME/.codex"
cat > "$SETTINGS" <<'EOF'
# keep this comment
model = "gpt-5.4"

[features]
hooks = false
shell_snapshot = true

[projects."/tmp/a"]
trust_level = "trusted"
EOF
run check; eq $? 1 "hooks = false: check says no"
run install; eq $? 0 "hooks = false: install updates"
eq "$(toml_json)" '{"model":"gpt-5.4","features":{"hooks":true,"shell_snapshot":true},"projects":{"/tmp/a":{"trust_level":"trusted"}}}' "other keys and tables are kept"
grep -q '# keep this comment' "$SETTINGS"; eq $? 0 "comments are kept"
run check; eq $? 0 "after update: check says yes"

reset; mkdir -p "$HOME/.codex"
cat > "$SETTINGS" <<'EOF'
model = "gpt-5.4"

[features]
shell_snapshot = true
EOF
run check; eq $? 1 "missing hooks in existing [features]: check says no"
run install; eq $? 0 "missing hooks: inserted under [features]"
eq "$(toml_json)" '{"model":"gpt-5.4","features":{"hooks":true,"shell_snapshot":true}}' "existing [features] key kept"
run check; eq $? 0 "after insert: check says yes"

reset; mkdir -p "$HOME/.codex"
printf 'model = "gpt-5.4"\nfeatures.hooks = false\n' > "$SETTINGS"
run check; eq $? 1 "dotted features.hooks = false: check says no"
run install; eq $? 0 "dotted key: install updates"
eq "$(toml_json)" '{"model":"gpt-5.4","features":{"hooks":true}}' "dotted key replaced cleanly"
run check; eq $? 0 "after dotted update: check says yes"

reset; mkdir -p "$HOME/.codex"
printf 'model = "gpt-5.4"\n' > "$SETTINGS"
run install; eq $? 0 "no [features] section: install appends one"
eq "$(toml_json)" '{"model":"gpt-5.4","features":{"hooks":true}}' "existing top-level key kept"
run check; eq $? 0 "after append: check says yes"

reset; mkdir -p "$HOME/.codex"; echo 'features = "bad"' > "$SETTINGS"
run install; eq $? 1 "non-table features: refused"
eq "$(cat "$SETTINGS")" 'features = "bad"' "non-table features: file left alone"

reset; mkdir -p "$HOME/.codex"; echo '[[[invalid' > "$SETTINGS"
run install; eq $? 1 "invalid TOML: refused"
eq "$(cat "$SETTINGS")" '[[[invalid' "invalid TOML: file left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
