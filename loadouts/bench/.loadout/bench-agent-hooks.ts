// bench-agent-hooks (../bench.loadout.ts): global SessionStart hooks that report
// an agent's conversation ID to bench (`bench agent record-run`, which reads the
// hook's JSON on stdin). An agent bench didn't launch in a home session has no
// $BENCH_RUN_ID, so there they do nothing.
//
// Each harness owns its config file (herdr-agent-hooks, Omarchy, themes and
// permissions live there too), so chezmoi doesn't own them: this adds or updates
// only our SessionStart hook and leaves every other key and hook untouched.
//
//   Antigravity: ~/.gemini/config/hooks.json   ("bench-agent" hook group)
//   Claude Code: ~/.claude/settings.json
//   Codex:       ~/.codex/hooks.json
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const HOOK = {
  type: "command",
  command: '[ -z "$BENCH_RUN_ID" ] || "$HOME/.local/bin/bench" agent record-run >/dev/null',
  timeout: 10,
};
const AGY_GROUP = { SessionStart: [HOOK] };
const CLAUDE_ENTRY = { matcher: "startup|resume|clear|compact", hooks: [HOOK] };
const CODEX_ENTRY = { matcher: "startup|resume|clear", hooks: [HOOK] };

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function paths() {
  const home = process.env.HOME!;
  return {
    agy: `${home}/.gemini/config/hooks.json`,
    claude: `${process.env.CLAUDE_CONFIG_DIR || `${home}/.claude`}/settings.json`,
    codex: `${home}/.codex/hooks.json`,
  };
}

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

/** A hook that runs `bench agent record-run`, bench by name or by its quoted path. */
const isOurHook = (hook: unknown) =>
  isObject(hook) && typeof hook.command === "string" && /bench"? agent record-run/.test(hook.command);

/** True when a SessionStart matcher group has a hook of ours. */
const isOurs = (entry: unknown): entry is JsonObject & { hooks: unknown[] } =>
  isObject(entry) && Array.isArray(entry.hooks) && entry.hooks.some(isOurHook);

/** Extracts `doc.hooks.SessionStart` as a list, checking its shape. */
function sessionStartList(doc: JsonObject, file: string): unknown[] {
  if (doc.hooks === undefined) return [];
  if (!isObject(doc.hooks)) throw new Error(`${file}: "hooks" is not an object`);
  if (doc.hooks.SessionStart === undefined) return [];
  if (!Array.isArray(doc.hooks.SessionStart)) throw new Error(`${file}: "hooks.SessionStart" is not an array`);
  return doc.hooks.SessionStart;
}

/** Checks that `doc.hooks.SessionStart` has exactly one entry of ours, matching `want`. */
function hasSessionStart(doc: JsonObject, file: string, want: JsonObject): boolean {
  const ours = sessionStartList(doc, file).filter(isOurs);
  return ours.length === 1 && Bun.deepEquals(ours[0], want);
}

/** Replaces our entry in `doc.hooks.SessionStart` (or appends it), keeping all others, and hooks that share an entry with ours. */
function withSessionStart(doc: JsonObject, file: string, want: JsonObject): JsonObject {
  const next: unknown[] = [];
  let inserted = false;
  for (const entry of sessionStartList(doc, file)) {
    if (!isOurs(entry)) {
      next.push(entry);
      continue;
    }
    const others = entry.hooks.filter((hook) => !isOurHook(hook));
    if (others.length > 0) next.push({ ...entry, hooks: others });
    if (!inserted) next.push(want);
    inserted = true;
  }
  if (!inserted) next.push(want);
  const hooks = isObject(doc.hooks) ? { ...doc.hooks, SessionStart: next } : { SessionStart: next };
  return { ...doc, hooks };
}

export async function check() {
  const files = paths();
  const missing: string[] = [];

  if (!Bun.deepEquals(readJson(files.agy)["bench-agent"], AGY_GROUP)) {
    missing.push(`Antigravity (${files.agy})`);
  }
  if (!hasSessionStart(readJson(files.claude), files.claude, CLAUDE_ENTRY)) {
    missing.push(`Claude Code (${files.claude})`);
  }
  if (!hasSessionStart(readJson(files.codex), files.codex, CODEX_ENTRY)) {
    missing.push(`Codex (${files.codex})`);
  }

  for (const item of missing) console.warn(`bench-agent-hooks: missing or outdated for ${item}`);
  return missing.length === 0;
}

export async function install() {
  const files = paths();

  const agyDoc = readJson(files.agy);
  if (!Bun.deepEquals(agyDoc["bench-agent"], AGY_GROUP)) {
    writeJson(files.agy, { ...agyDoc, "bench-agent": AGY_GROUP });
  }

  const targets: [string, JsonObject][] = [
    [files.claude, CLAUDE_ENTRY],
    [files.codex, CODEX_ENTRY],
  ];
  for (const [file, want] of targets) {
    const doc = readJson(file);
    if (!hasSessionStart(doc, file, want)) writeJson(file, withSessionStart(doc, file, want));
  }
}
