// herdr-agent-hooks (../herdr.loadout.ts): global SessionStart hooks that load
// the herdr-core skill, `hc --skill` and `herdr-app --skill` into coding agents
// whenever they start inside Herdr (calling `~/.local/bin/herdr-agent-context`).
//
// Each harness owns its config file (workmux, Omarchy, themes, permissions and
// other hooks live there too), so chezmoi doesn't own them: this adds or
// updates only our SessionStart entry and leaves every other key and hook
// untouched.
//
//   Antigravity: ~/.gemini/config/hooks.json   ("herdr-skills" hook group)
//   Claude Code: ~/.claude/settings.json       (8 chunked hooks; 10k-char cap/hook)
//   Codex:       ~/.codex/hooks.json           (additionalContextLimit: 16000)
//   Gemini CLI:  ~/.gemini/settings.json       (timeout in ms)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const CMD = '"$HOME/.local/bin/herdr-agent-context"';
const CLAUDE_SLOTS = 8;

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function paths() {
  const home = process.env.HOME!;
  const claude = process.env.CLAUDE_CONFIG_DIR || `${home}/.claude`;
  return {
    agy: `${home}/.gemini/config/hooks.json`,
    claude: `${claude}/settings.json`,
    codex: `${home}/.codex/hooks.json`,
    gemini: `${home}/.gemini/settings.json`,
  };
}

const AGY_GROUP = {
  SessionStart: [
    {
      type: "command",
      command: `${CMD} agy`,
      timeout: 10,
    },
  ],
};

const CLAUDE_ENTRY = {
  matcher: "startup|resume|clear|compact",
  hooks: Array.from({ length: CLAUDE_SLOTS }, (_, i) => ({
    type: "command",
    command: `${CMD} claude ${i + 1} ${CLAUDE_SLOTS}`,
    timeout: 10,
  })),
};

const CODEX_ENTRY = {
  matcher: "startup|resume|clear",
  hooks: [
    {
      type: "command",
      command: `${CMD} codex`,
      timeout: 10,
      additionalContextLimit: 16000,
    },
  ],
};

const GEMINI_ENTRY = {
  hooks: [
    {
      type: "command",
      command: `${CMD} gemini`,
      timeout: 10000,
    },
  ],
};

/** Reads a JSON object from `file`; `{}` when the file doesn't exist yet. */
function readJson(file: string): JsonObject {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error: any) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
  const parsed: unknown = JSON.parse(text);
  if (!isObject(parsed)) throw new Error(`${file} is not a JSON object`);
  return parsed;
}

function writeJson(file: string, data: JsonObject) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

/** True when a SessionStart matcher group belongs to `herdr-agent-context`. */
function isOurs(entry: unknown): boolean {
  if (!isObject(entry) || !Array.isArray(entry.hooks)) return false;
  return entry.hooks.some(
    (hook) => isObject(hook) && typeof hook.command === "string" && hook.command.includes("herdr-agent-context"),
  );
}

/** Extracts `doc.hooks.SessionStart` as a list, checking its shape. */
function sessionStartList(doc: JsonObject, file: string): unknown[] {
  if (doc.hooks === undefined) return [];
  if (!isObject(doc.hooks)) throw new Error(`${file}: "hooks" is not an object`);
  if (doc.hooks.SessionStart === undefined) return [];
  if (!Array.isArray(doc.hooks.SessionStart)) throw new Error(`${file}: "hooks.SessionStart" is not an array`);
  return doc.hooks.SessionStart;
}

/** Checks that `doc.hooks.SessionStart` has exactly one entry matching `want`. */
function hasSessionStart(doc: JsonObject, file: string, want: JsonObject): boolean {
  const ours = sessionStartList(doc, file).filter(isOurs);
  return ours.length === 1 && Bun.deepEquals(ours[0], want);
}

/** Replaces our entry in `doc.hooks.SessionStart` (or appends it), keeping all others. */
function withSessionStart(doc: JsonObject, file: string, want: JsonObject): JsonObject {
  const list = sessionStartList(doc, file);
  const next: unknown[] = [];
  let inserted = false;
  for (const entry of list) {
    if (isOurs(entry)) {
      if (!inserted) {
        next.push(want);
        inserted = true;
      }
      continue;
    }
    next.push(entry);
  }
  if (!inserted) next.push(want);
  const hooks = isObject(doc.hooks) ? { ...doc.hooks, SessionStart: next } : { SessionStart: next };
  return { ...doc, hooks };
}

export async function check() {
  const files = paths();
  const missing: string[] = [];

  const agyDoc = readJson(files.agy);
  if (!Bun.deepEquals(agyDoc["herdr-skills"], AGY_GROUP)) {
    missing.push(`Antigravity (${files.agy})`);
  }
  if (!hasSessionStart(readJson(files.claude), files.claude, CLAUDE_ENTRY)) {
    missing.push(`Claude Code (${files.claude})`);
  }
  if (!hasSessionStart(readJson(files.codex), files.codex, CODEX_ENTRY)) {
    missing.push(`Codex (${files.codex})`);
  }
  if (!hasSessionStart(readJson(files.gemini), files.gemini, GEMINI_ENTRY)) {
    missing.push(`Gemini CLI (${files.gemini})`);
  }

  for (const item of missing) console.warn(`herdr-agent-hooks: missing or outdated for ${item}`);
  return missing.length === 0;
}

export async function install() {
  const files = paths();

  const agyDoc = readJson(files.agy);
  if (!Bun.deepEquals(agyDoc["herdr-skills"], AGY_GROUP)) {
    writeJson(files.agy, { ...agyDoc, "herdr-skills": AGY_GROUP });
  }

  const targets: [string, JsonObject][] = [
    [files.claude, CLAUDE_ENTRY],
    [files.codex, CODEX_ENTRY],
    [files.gemini, GEMINI_ENTRY],
  ];
  for (const [file, want] of targets) {
    const doc = readJson(file);
    if (!hasSessionStart(doc, file, want)) {
      writeJson(file, withSessionStart(doc, file, want));
    }
  }
}
