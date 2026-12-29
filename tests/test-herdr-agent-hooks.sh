#!/usr/bin/env bash
# Tests loadouts/herdr/.loadout/herdr-agent-hooks.ts in a throwaway $HOME:
# installing into empty and populated configs, preserving unrelated keys and
# hooks, replacing outdated/duplicate entries, $CLAUDE_CONFIG_DIR override,
# and refusing malformed JSON files without modifying them.
# Run: tests/test-herdr-agent-hooks.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/herdr/.loadout/herdr-agent-hooks.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
unset CLAUDE_CONFIG_DIR

AGY="$HOME/.gemini/config/hooks.json"
CLAUDE="$HOME/.claude/settings.json"
CODEX="$HOME/.codex/hooks.json"
GEMINI="$HOME/.gemini/settings.json"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" > "$WORK/out" 2>&1 < /dev/null; }
said() { grep -q "$1" "$WORK/out" && ok "$2" || bad "$2 ($(cat "$WORK/out"))"; }
reset() { rm -rf "$HOME"; mkdir -p "$HOME"; }

reset
run check; eq $? 1 "fresh HOME: check says no"
said "Antigravity" "check names Antigravity"
said "Claude Code" "check names Claude Code"
said "Codex" "check names Codex"
said "Gemini CLI" "check names Gemini CLI"

run install; eq $? 0 "fresh HOME: install works"
run check; eq $? 0 "after install: check says yes"
eq "$(jq -r '."herdr-skills".SessionStart[0].command' "$AGY")" '"$HOME/.local/bin/herdr-agent-context" agy' "agy hook written"
eq "$(jq -r '.hooks.SessionStart[0].hooks | length' "$CLAUDE")" "8" "claude registers 8 chunk slots"
eq "$(jq -r '.hooks.SessionStart[0].matcher' "$CLAUDE")" "startup|resume|clear|compact" "claude matcher covers startup, resume, clear and compact"
eq "$(jq -r '.hooks.SessionStart[0].hooks[0].additionalContextLimit' "$CODEX")" "16000" "codex sets additionalContextLimit"
eq "$(jq -r '.hooks.SessionStart[0].hooks[0].timeout' "$GEMINI")" "10000" "gemini timeout is in ms"
run install; eq $? 0 "second install is idempotent"
run check; eq $? 0 "check still passes"

reset
mkdir -p "$(dirname "$AGY")" "$(dirname "$CLAUDE")" "$(dirname "$CODEX")" "$(dirname "$GEMINI")"
cat > "$AGY" <<'EOF'
{"herdr":{"PreInvocation":[{"type":"command","command":"herdr-agent-state.sh"}]},"workmux-status":{"Stop":[{"type":"command","command":"workmux set-window-status done"}]}}
EOF
cat > "$CLAUDE" <<'EOF'
{"theme":"auto","cleanupPeriodDays":180,"hooks":{"SessionStart":[{"matcher":"startup|resume","hooks":[{"type":"command","command":"workmux register-agent"}]}],"Stop":[{"hooks":[{"type":"command","command":"workmux set-window-status done"}]}]}}
EOF
cat > "$CODEX" <<'EOF'
{"hooks":{"SessionStart":[{"matcher":"startup|resume|clear","hooks":[{"type":"command","command":"workmux register-agent"}]}]}}
EOF
cat > "$GEMINI" <<'EOF'
{"context":{"fileName":["AGENTS.md"]},"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"workmux register-agent"}]}]}}
EOF

run check; eq $? 1 "existing hooks without ours: check says no"
run install; eq $? 0 "install merges into populated configs"
run check; eq $? 0 "after merge: check says yes"
eq "$(jq -r '.herdr.PreInvocation[0].command' "$AGY")" "herdr-agent-state.sh" "agy preserves herdr group"
eq "$(jq -r '."workmux-status".Stop[0].command' "$AGY")" "workmux set-window-status done" "agy preserves workmux-status group"
eq "$(jq -r '.theme' "$CLAUDE")" "auto" "claude preserves unrelated keys"
eq "$(jq -r '.hooks.SessionStart | length' "$CLAUDE")" "2" "claude keeps workmux SessionStart alongside ours"
eq "$(jq -r '.hooks.SessionStart[0].hooks[0].command' "$CLAUDE")" "workmux register-agent" "claude keeps workmux entry first"
eq "$(jq -r '.hooks.Stop[0].hooks[0].command' "$CLAUDE")" "workmux set-window-status done" "claude preserves other hook events"
eq "$(jq -r '.hooks.SessionStart | length' "$CODEX")" "2" "codex keeps workmux SessionStart alongside ours"
eq "$(jq -r '.context.fileName[0]' "$GEMINI")" "AGENTS.md" "gemini preserves unrelated keys"
eq "$(jq -r '.hooks.SessionStart | length' "$GEMINI")" "2" "gemini keeps workmux SessionStart alongside ours"

# Outdated and duplicated entries are replaced cleanly without touching workmux.
cat > "$CODEX" <<'EOF'
{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"\"$HOME/.local/bin/herdr-agent-context\" codex","timeout":5}]},{"matcher":"startup","hooks":[{"type":"command","command":"workmux register-agent"}]},{"hooks":[{"type":"command","command":"\"$HOME/.local/bin/herdr-agent-context\" codex"}]}]}}
EOF
run check; eq $? 1 "outdated/duplicate codex entry: check says no"
run install; eq $? 0 "install repairs outdated/duplicate codex entry"
run check; eq $? 0 "after repair: check says yes"
eq "$(jq -r '.hooks.SessionStart | length' "$CODEX")" "2" "duplicates collapsed to one"
eq "$(jq -r '[.hooks.SessionStart[].hooks[].command] | map(select(. == "workmux register-agent")) | length' "$CODEX")" "1" "workmux kept during repair"

# CLAUDE_CONFIG_DIR override.
reset; export CLAUDE_CONFIG_DIR="$WORK/custom-claude"
run install; eq $? 0 "install with CLAUDE_CONFIG_DIR works"
run check; eq $? 0 "check with CLAUDE_CONFIG_DIR passes"
eq "$(jq -r '.hooks.SessionStart[0].hooks | length' "$WORK/custom-claude/settings.json")" "8" "written to CLAUDE_CONFIG_DIR"
eq "$([[ -e "$CLAUDE" ]] && echo yes || echo no)" "no" "default ~/.claude untouched"
unset CLAUDE_CONFIG_DIR

# Malformed config is refused and left alone.
reset; mkdir -p "$(dirname "$CLAUDE")"; echo '[1,2]' > "$CLAUDE"
run install; eq $? 1 "non-object JSON: refused"
eq "$(cat "$CLAUDE")" "[1,2]" "non-object JSON: left alone"

reset; mkdir -p "$(dirname "$GEMINI")"; echo '{"hooks":{"SessionStart":"bad"}}' > "$GEMINI"
run install; eq $? 1 "non-array SessionStart: refused"
eq "$(cat "$GEMINI")" '{"hooks":{"SessionStart":"bad"}}' "non-array SessionStart: left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
