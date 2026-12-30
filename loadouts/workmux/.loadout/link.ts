// Links brew's workmux into ~/.local/bin/workmux so programs started by
// herdr-core (whose PATH has ~/.local/bin, not brew's bin) can run it, and
// marks every agent as declined in workmux's setup.json so interactive runs
// don't prompt to install status tracking hooks or bundled skills.
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { brewPrefix } from "#brew";

const HOME = process.env.HOME!;
const WORKMUX = `${await brewPrefix()}/bin/workmux`;
const LINK = `${HOME}/.local/bin/workmux`;

const stateHome = process.env.XDG_STATE_HOME?.startsWith("/") ? process.env.XDG_STATE_HOME : `${HOME}/.local/state`;
const SETUP_STATE = `${stateHome}/workmux/setup.json`;

const DECLINED_HOOKS = ["agy", "claude", "codex", "copilot", "gemini", "grok", "omp", "opencode", "pi"] as const;
const DECLINED_SKILLS = ["claude", "omp", "opencode", "pi"] as const;

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

const linkStat = () => {
  try {
    return lstatSync(LINK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};

function readSetupState(): JsonObject | undefined {
  if (!existsSync(SETUP_STATE)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(SETUP_STATE, "utf8"));
  } catch (error) {
    throw new Error(`${SETUP_STATE} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isObject(parsed)) throw new Error(`${SETUP_STATE}: expected a JSON object`);
  if (parsed.declined !== undefined && !isStringArray(parsed.declined)) {
    throw new Error(`${SETUP_STATE}: expected 'declined' to be a string array`);
  }
  if (parsed.declined_skills !== undefined && !isStringArray(parsed.declined_skills)) {
    throw new Error(`${SETUP_STATE}: expected 'declined_skills' to be a string array`);
  }
  return parsed;
}

const mergeUnique = (existing: string[] | undefined, required: readonly string[]) => {
  const out = [...(existing ?? [])];
  for (const item of required) if (!out.includes(item)) out.push(item);
  return out;
};

function setupStateReady(state: JsonObject | undefined): boolean {
  if (!state) return false;
  const hooks = isStringArray(state.declined) ? state.declined : [];
  const skills = isStringArray(state.declined_skills) ? state.declined_skills : [];
  return DECLINED_HOOKS.every((a) => hooks.includes(a)) && DECLINED_SKILLS.every((a) => skills.includes(a));
}

export async function check() {
  const stat = linkStat();
  const linked = Boolean(stat?.isSymbolicLink() && readlinkSync(LINK) === WORKMUX);
  if (!linked) return false;
  return setupStateReady(readSetupState());
}

export async function install() {
  if (!existsSync(WORKMUX)) throw new Error(`workmux is missing: ${WORKMUX}`);
  mkdirSync(dirname(LINK), { recursive: true });
  const link = linkStat();
  if (link && !link.isSymbolicLink()) throw new Error(`refusing to replace non-symlink: ${LINK}`);
  if (link && readlinkSync(LINK) !== WORKMUX) rmSync(LINK);
  if (!linkStat()) symlinkSync(WORKMUX, LINK);

  const current = readSetupState();
  if (!setupStateReady(current)) {
    const next: JsonObject = {
      ...(current ?? {}),
      declined: mergeUnique(current?.declined as string[] | undefined, DECLINED_HOOKS),
      declined_skills: mergeUnique(current?.declined_skills as string[] | undefined, DECLINED_SKILLS),
    };
    mkdirSync(dirname(SETUP_STATE), { recursive: true });
    writeFileSync(SETUP_STATE, `${JSON.stringify(next, null, 2)}\n`);
  }
}
