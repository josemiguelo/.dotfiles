// Transitional cleanup: removes agent status hooks, plugins, skills and state
// left behind by the retired `workmux-setup` script (`workmux setup --hooks
// --skills`), which has no uninstall of its own. Leaves every unrelated key,
// hook (such as herdr-agent-context), plugin and custom skill untouched.
// Delete this script once every machine has run it.
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type JsonObject = Record<string, unknown>;

const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);
const WORKMUX_CMD = /^workmux (?:set-window-status|register-agent)\b/;
const isWorkmuxHook = (v: unknown) => isObject(v) && typeof v.command === "string" && WORKMUX_CMD.test(v.command.trim());

// The exact SKILL.md workmux ships for `open-pr` (the only bundled skill whose
// body doesn't mention `workmux`): compare before deleting so a custom skill
// with the same generic name is never touched.
const OPEN_PR_SKILL = `---
name: open-pr
description: Write a PR description using conversation context and open PR creation in browser.
disable-model-invocation: true
allowed-tools: Read, Bash, Glob, Grep
---

<!-- This is a starting point. Customize the template and guidelines to match your team's PR conventions. -->

## Gather context

1. Get the base branch (usually \`main\` or \`master\`)
2. Get the diff: \`git diff <base>...HEAD\`
3. Get commit messages: \`git log <base>...HEAD --format="%s"\`
4. Read changed files to understand the broader context

## Commit uncommitted changes

1. Run \`git status\` to check for uncommitted changes
2. If changes exist, commit them before proceeding

## Write PR description

Use this template:

\`\`\`markdown
## Summary

[1-2 sentences: what this PR does and why]

## Changes

- [Key change 1]
- [Key change 2]
- [Key change 3]

## Testing

[How you verified it works]
\`\`\`

Guidelines:

- Lead with a concise summary of what the PR does
- Explain the "why" before the "how"
- Use the conversation context to inform the description
- Include before/after comparisons for UI or performance changes
- Be direct and to the point

## Create the PR

1. Write a short PR title (max 72 characters)

2. Ensure the branch is pushed:
   \`\`\`bash
   git push -u origin HEAD
   \`\`\`

3. Open PR creation in browser (do NOT create directly):
   \`\`\`bash
   gh pr create --web --title "<title>" --body "<body>"
   \`\`\``;

const SKILLS = ["merge", "rebase", "worktree", "coordinator", "open-pr", "workmux"];

function paths() {
  const home = process.env.HOME!;
  const xdgConfig = process.env.XDG_CONFIG_HOME || `${home}/.config`;
  const xdgState = process.env.XDG_STATE_HOME || `${home}/.local/state`;
  const claude = process.env.CLAUDE_CONFIG_DIR || `${home}/.claude`;
  const pi = `${home}/.pi/agent`;
  const codex = `${home}/.codex`;
  const gemini = `${home}/.gemini`;
  const copilot = process.env.COPILOT_CONFIG_DIR || `${home}/.copilot`;
  const opencode = process.env.OPENCODE_CONFIG_DIR || `${xdgConfig}/opencode`;
  return {
    hooksFiles: [
      { path: `${claude}/settings.json`, style: "hooks" as const, keepEmptyHooks: false },
      { path: `${codex}/hooks.json`, style: "hooks" as const, keepEmptyHooks: true },
      { path: `${gemini}/settings.json`, style: "hooks" as const, keepEmptyHooks: false },
      { path: `${gemini}/config/hooks.json`, style: "agy" as const, keepEmptyHooks: false },
    ],
    removeFiles: [
      `${copilot}/hooks/workmux-status.json`,
      `${pi}/extensions/workmux-status.ts`,
      `${opencode}/plugins/workmux-status`,
      `${opencode}/plugins/workmux-status.ts`,
      `${opencode}/plugin/workmux-status.ts`,
      `${opencode}/.workmux-status.json`,
      `${xdgState}/workmux-setup`,
    ],
    skillDirs: [`${claude}/skills`, `${pi}/skills`, `${opencode}/skills`],
  };
}

function readJson(file: string): JsonObject | undefined {
  if (!existsSync(file)) return undefined;
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!isObject(parsed)) throw new Error(`${file} is not a JSON object`);
  return parsed;
}

/** Strips workmux hooks from `{ hooks: { Event: [ { hooks: [...] } ] } }`. */
function stripStandardHooks(root: JsonObject, keepEmptyHooks: boolean): { next: JsonObject; changed: boolean } {
  if (!isObject(root.hooks)) return { next: root, changed: false };
  let changed = false;
  const nextHooks: JsonObject = {};
  for (const [event, groups] of Object.entries(root.hooks)) {
    if (!Array.isArray(groups)) {
      nextHooks[event] = groups;
      continue;
    }
    const keptGroups: unknown[] = [];
    for (const group of groups) {
      if (isWorkmuxHook(group)) {
        changed = true;
        continue;
      }
      if (isObject(group) && Array.isArray(group.hooks)) {
        const kept = group.hooks.filter((h) => !isWorkmuxHook(h));
        if (kept.length !== group.hooks.length) changed = true;
        if (kept.length > 0) keptGroups.push({ ...group, hooks: kept });
      } else {
        keptGroups.push(group);
      }
    }
    if (keptGroups.length > 0) nextHooks[event] = keptGroups;
  }
  if (!changed) return { next: root, changed: false };
  const next: JsonObject = { ...root };
  if (Object.keys(nextHooks).length > 0 || keepEmptyHooks) next.hooks = nextHooks;
  else delete next.hooks;
  return { next, changed: true };
}

/** Strips workmux hooks from Antigravity's `{ GroupName: { Event: [ { command } ] } }`. */
function stripAgyHooks(root: JsonObject): { next: JsonObject; changed: boolean } {
  let changed = false;
  const next: JsonObject = {};
  for (const [groupName, events] of Object.entries(root)) {
    if (!isObject(events)) {
      next[groupName] = events;
      continue;
    }
    const nextEvents: JsonObject = {};
    let groupChanged = false;
    for (const [event, list] of Object.entries(events)) {
      if (!Array.isArray(list)) {
        nextEvents[event] = list;
        continue;
      }
      const kept = list.filter((h) => !isWorkmuxHook(h));
      if (kept.length !== list.length) {
        changed = true;
        groupChanged = true;
      }
      if (kept.length > 0) nextEvents[event] = kept;
    }
    if (!groupChanged || Object.keys(nextEvents).length > 0) next[groupName] = groupChanged ? nextEvents : events;
  }
  return { next, changed };
}

type SkillMatch = "workmux" | "custom-open-pr" | "other";

function classifySkill(dir: string, name: string): SkillMatch {
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return "other";
  const entries = readdirSync(dir);
  if (entries.length !== 1 || entries[0] !== "SKILL.md") return "other";
  const file = join(dir, "SKILL.md");
  const fileStat = lstatSync(file, { throwIfNoEntry: false });
  if (!fileStat || !fileStat.isFile()) return "other";
  const text = readFileSync(file, "utf8");
  if (name === "open-pr") return text.trim() === OPEN_PR_SKILL.trim() ? "workmux" : "custom-open-pr";
  return /\bworkmux\b/i.test(text) ? "workmux" : "other";
}

function scan() {
  const { hooksFiles, removeFiles, skillDirs } = paths();
  const hookEdits: { path: string; next: JsonObject }[] = [];
  for (const spec of hooksFiles) {
    const parsed = readJson(spec.path);
    if (!parsed) continue;
    const res = spec.style === "agy" ? stripAgyHooks(parsed) : stripStandardHooks(parsed, spec.keepEmptyHooks);
    if (res.changed) hookEdits.push({ path: spec.path, next: res.next });
  }
  const filesToDelete = removeFiles.filter((p) => lstatSync(p, { throwIfNoEntry: false }) !== undefined);
  const skillsToDelete: string[] = [];
  const customOpenPr: string[] = [];
  for (const root of skillDirs) {
    for (const name of SKILLS) {
      const dir = join(root, name);
      const kind = classifySkill(dir, name);
      if (kind === "workmux") skillsToDelete.push(dir);
      else if (kind === "custom-open-pr") customOpenPr.push(dir);
    }
  }
  return { hookEdits, filesToDelete, skillsToDelete, customOpenPr };
}

export async function check() {
  const { hookEdits, filesToDelete, skillsToDelete } = scan();
  return hookEdits.length === 0 && filesToDelete.length === 0 && skillsToDelete.length === 0;
}

export async function install() {
  const { hookEdits, filesToDelete, skillsToDelete, customOpenPr } = scan();
  for (const edit of hookEdits) writeFileSync(edit.path, `${JSON.stringify(edit.next, null, 2)}\n`);
  for (const p of filesToDelete) rmSync(p, { recursive: true, force: true });
  for (const dir of skillsToDelete) rmSync(dir, { recursive: true, force: true });
  for (const dir of customOpenPr) console.warn(`workmux-agents-cleanup: keeping customized open-pr skill at ${dir}`);
}
