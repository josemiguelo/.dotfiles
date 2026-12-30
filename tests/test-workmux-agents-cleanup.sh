#!/usr/bin/env bash
# Tests loadouts/workmux/.loadout/agents-cleanup.ts: removes workmux hooks,
# plugins, bundled skills and setup state across all harnesses while keeping
# unrelated hooks, custom skills, linked skills and valid JSON intact.
# Run: tests/test-workmux-agents-cleanup.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO/loadouts/workmux/.loadout/agents-cleanup.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }

H="$WORK/home"
run() {
  env -u CLAUDE_CONFIG_DIR -u COPILOT_CONFIG_DIR -u OPENCODE_CONFIG_DIR -u XDG_STATE_HOME -u XDG_CONFIG_HOME \
    HOME="$H" loadout bun "$REPO/tests/run-module.ts" "$SCRIPT" "$@" > "$WORK/out" 2>&1 < /dev/null
}

mkdir -p \
  "$H/.claude/skills/merge" \
  "$H/.claude/skills/open-pr" \
  "$H/.claude/skills/herdr-core" \
  "$H/.codex" \
  "$H/.gemini/config" \
  "$H/.copilot/hooks" \
  "$H/.pi/agent/extensions" \
  "$H/.pi/agent/skills/open-pr" \
  "$H/.config/opencode/plugins/workmux-status" \
  "$H/.config/opencode/plugins/other-plugin" \
  "$H/.local/state/workmux-setup" \
  "$H/.local/state/workmux" \
  "$WORK/skills-repo/worktree"

# Linked skill from skills repo: must never be deleted even though named worktree.
echo "workmux mention" > "$WORK/skills-repo/worktree/SKILL.md"
ln -s "$WORK/skills-repo/worktree" "$H/.claude/skills/worktree"

# Workmux-owned merge skill.
echo "Run workmux merge to finish." > "$H/.claude/skills/merge/SKILL.md"
# Unrelated skill.
echo "herdr core" > "$H/.claude/skills/herdr-core/SKILL.md"
# Customized open-pr skill in pi: kept + warned.
echo "custom open-pr instructions" > "$H/.pi/agent/skills/open-pr/SKILL.md"
# Exact shipped open-pr skill in claude: deleted.
cat > "$H/.claude/skills/open-pr/SKILL.md" <<'SKILL'
---
name: open-pr
description: Write a PR description using conversation context and open PR creation in browser.
disable-model-invocation: true
allowed-tools: Read, Bash, Glob, Grep
---

<!-- This is a starting point. Customize the template and guidelines to match your team's PR conventions. -->

## Gather context

1. Get the base branch (usually `main` or `master`)
2. Get the diff: `git diff <base>...HEAD`
3. Get commit messages: `git log <base>...HEAD --format="%s"`
4. Read changed files to understand the broader context

## Commit uncommitted changes

1. Run `git status` to check for uncommitted changes
2. If changes exist, commit them before proceeding

## Write PR description

Use this template:

```markdown
## Summary

[1-2 sentences: what this PR does and why]

## Changes

- [Key change 1]
- [Key change 2]
- [Key change 3]

## Testing

[How you verified it works]
```

Guidelines:

- Lead with a concise summary of what the PR does
- Explain the "why" before the "how"
- Use the conversation context to inform the description
- Include before/after comparisons for UI or performance changes
- Be direct and to the point

## Create the PR

1. Write a short PR title (max 72 characters)

2. Ensure the branch is pushed:
   ```bash
   git push -u origin HEAD
   ```

3. Open PR creation in browser (do NOT create directly):
   ```bash
   gh pr create --web --title "<title>" --body "<body>"
   ```
SKILL

# Claude settings with a mixed group and an unrelated key.
cat > "$H/.claude/settings.json" <<'JSON'
{
  "cleanupPeriodDays": 180,
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup",
        "hooks": [
          { "type": "command", "command": "workmux register-agent" },
          { "type": "command", "command": "\"$HOME/.local/bin/herdr-agent-context\" claude 1 8" }
        ]
      }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "workmux set-window-status done" }] }
    ]
  }
}
JSON

# Codex hooks.
cat > "$H/.codex/hooks.json" <<'JSON'
{
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "workmux register-agent" }] },
      { "hooks": [{ "type": "command", "command": "\"$HOME/.local/bin/herdr-agent-context\" codex" }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "workmux set-window-status done" }] }
    ]
  }
}
JSON

# Gemini CLI settings.
cat > "$H/.gemini/settings.json" <<'JSON'
{
  "theme": "dark",
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "workmux register-agent" }] },
      { "hooks": [{ "type": "command", "command": "\"$HOME/.local/bin/herdr-agent-context\" gemini" }] }
    ]
  }
}
JSON

# Antigravity hooks with herdr + workmux-status + herdr-skills.
cat > "$H/.gemini/config/hooks.json" <<'JSON'
{
  "herdr": {
    "PreInvocation": [{ "type": "command", "command": "bash herdr-agent-state.sh" }]
  },
  "workmux-status": {
    "PreInvocation": [{ "type": "command", "command": "workmux register-agent >/dev/null 2>&1 || true; printf '{}\\n'" }],
    "Stop": [{ "type": "command", "command": "workmux set-window-status done >/dev/null 2>&1 || true; printf '{}\\n'" }]
  },
  "herdr-skills": {
    "SessionStart": [{ "type": "command", "command": "\"$HOME/.local/bin/herdr-agent-context\" agy" }]
  }
}
JSON

echo '{}' > "$H/.copilot/hooks/workmux-status.json"
echo '// pi' > "$H/.pi/agent/extensions/workmux-status.ts"
echo '// oc' > "$H/.config/opencode/plugins/workmux-status/index.ts"
echo '// keep' > "$H/.config/opencode/plugins/other-plugin/index.ts"
echo '0.1.285' > "$H/.local/state/workmux-setup/version"
echo 'keep' > "$H/.local/state/workmux/data"

run check; eq $? 1 "dirty machine: check says no"
run install; eq $? 0 "install: succeeds" || cat "$WORK/out"
grep -q 'keeping customized open-pr skill' "$WORK/out" && ok "customized open-pr skill warned" || bad "customized open-pr skill not warned"
run check; eq $? 0 "cleaned machine: check says yes"

! grep -q workmux "$H/.claude/settings.json" && ok "claude: workmux hooks removed" || bad "claude: workmux hooks remain"
grep -q herdr-agent-context "$H/.claude/settings.json" && ok "claude: mixed-group herdr hook kept" || bad "claude: herdr hook lost"
grep -q cleanupPeriodDays "$H/.claude/settings.json" && ok "claude: other keys kept" || bad "claude: other keys lost"
! grep -q '"Stop"' "$H/.claude/settings.json" && ok "claude: empty Stop event dropped" || bad "claude: empty Stop remained"

! grep -q workmux "$H/.codex/hooks.json" && ok "codex: workmux hooks removed" || bad "codex: workmux hooks remain"
grep -q herdr-agent-context "$H/.codex/hooks.json" && ok "codex: herdr hook kept" || bad "codex: herdr hook lost"

! grep -q workmux "$H/.gemini/settings.json" && ok "gemini: workmux hooks removed" || bad "gemini: workmux hooks remain"
grep -q herdr-agent-context "$H/.gemini/settings.json" && ok "gemini: herdr hook kept" || bad "gemini: herdr hook lost"

! grep -q workmux "$H/.gemini/config/hooks.json" && ok "agy: workmux-status group removed" || bad "agy: workmux remained"
grep -q herdr-skills "$H/.gemini/config/hooks.json" && ok "agy: herdr-skills kept" || bad "agy: herdr-skills lost"
grep -q herdr-agent-state "$H/.gemini/config/hooks.json" && ok "agy: herdr group kept" || bad "agy: herdr group lost"

[[ ! -e "$H/.copilot/hooks/workmux-status.json" ]] && ok "copilot hook removed" || bad "copilot hook left"
[[ ! -e "$H/.pi/agent/extensions/workmux-status.ts" ]] && ok "pi extension removed" || bad "pi extension left"
[[ ! -e "$H/.config/opencode/plugins/workmux-status" ]] && ok "opencode workmux plugin removed" || bad "opencode workmux plugin left"
[[ -f "$H/.config/opencode/plugins/other-plugin/index.ts" ]] && ok "opencode other plugin kept" || bad "opencode other plugin lost"
[[ ! -e "$H/.local/state/workmux-setup" ]] && ok "workmux-setup state removed" || bad "workmux-setup state left"
[[ -f "$H/.local/state/workmux/data" ]] && ok "workmux own state kept" || bad "workmux own state lost"

[[ ! -e "$H/.claude/skills/merge" ]] && ok "workmux merge skill removed" || bad "workmux merge skill left"
[[ ! -e "$H/.claude/skills/open-pr" ]] && ok "shipped open-pr skill removed" || bad "shipped open-pr skill left"
[[ -L "$H/.claude/skills/worktree" ]] && ok "symlinked worktree skill preserved" || bad "symlinked worktree skill deleted"
[[ -f "$H/.claude/skills/herdr-core/SKILL.md" ]] && ok "herdr-core skill preserved" || bad "herdr-core skill deleted"
[[ -f "$H/.pi/agent/skills/open-pr/SKILL.md" ]] && ok "customized open-pr skill preserved" || bad "customized open-pr skill deleted"

# Invalid JSON is refused rather than overwritten.
echo '{broken' > "$H/.claude/settings.json"
run install; eq "$(( $? != 0 ))" 1 "invalid JSON: install refuses"
eq "$(cat "$H/.claude/settings.json")" '{broken' "invalid JSON: file untouched"

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
