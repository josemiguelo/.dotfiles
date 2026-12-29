// agy-settings (../antigravity.loadout.ts): the keys of Antigravity CLI's
// ~/.gemini/antigravity-cli/settings.json that every machine sets, each
// written on its own. agy and Omarchy write to the same file (altScreenMode,
// theme, model, trustedWorkspaces, user permissions), so chezmoi doesn't own
// it: every other key and rule is left as it is.
//
// agentMode: "auto" + enableTerminalSandbox: true keeps Auto mode and the OS
// terminal sandbox on.
//
// permissions.allow adds:
// - Homebrew's prefix (read_file), on Linux ~/.local/share/herdr-app (read_file),
//   and ~/.local/share/loadout/bin (write_file) so sandboxed shells see Homebrew
//   tools (workmux, jq, yq), herdr-app's symlink target, and loadout's bun wrapper
//   instead of failing with `command not found` or `read-only file system`.
// - command(hc) and command(herdr-app) so unsandboxed Herdr calls work across
//   any repo without repeated prompts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { brewPrefix } from "#brew";

const HOME = process.env.HOME!;
const SETTINGS = `${HOME}/.gemini/antigravity-cli/settings.json`;
const WANTED: Record<string, unknown> = {
  agentMode: "auto",
  enableTerminalSandbox: true,
};

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

async function wantedAllow(): Promise<string[]> {
  const rules = [`read_file(${await brewPrefix()})`, `write_file(${HOME}/.local/share/loadout/bin)`];
  if (process.platform === "linux") rules.push(`read_file(${HOME}/.local/share/herdr-app)`);
  rules.push("command(hc)", "command(herdr-app)");
  return rules;
}

/** The settings file's object; {} when there's no file yet. */
function read(): JsonObject {
  let text: string;
  try {
    text = readFileSync(SETTINGS, "utf8");
  } catch (error: any) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
  const settings: unknown = JSON.parse(text);
  if (!isObject(settings)) throw new Error(`${SETTINGS} is not a JSON object`);
  return settings;
}

function allowList(settings: JsonObject): string[] {
  if (settings.permissions === undefined) return [];
  if (!isObject(settings.permissions)) throw new Error(`${SETTINGS}: "permissions" is not an object`);
  if (settings.permissions.allow === undefined) return [];
  if (!Array.isArray(settings.permissions.allow)) throw new Error(`${SETTINGS}: "permissions.allow" is not an array`);
  return settings.permissions.allow as string[];
}

const missingKeys = (settings: JsonObject) =>
  Object.keys(WANTED).filter((key) => settings[key] !== WANTED[key]);

export async function check() {
  const settings = read();
  const keys = missingKeys(settings);
  const current = allowList(settings);
  const missingAllow = (await wantedAllow()).filter((rule) => !current.includes(rule));
  for (const key of keys) console.warn(`agy-settings: ${key} isn't ${JSON.stringify(WANTED[key])}`);
  for (const rule of missingAllow) console.warn(`agy-settings: permissions.allow missing ${JSON.stringify(rule)}`);
  return keys.length === 0 && missingAllow.length === 0;
}

export async function install() {
  const settings = read();
  for (const key of missingKeys(settings)) settings[key] = WANTED[key];
  const current = allowList(settings);
  const missingAllow = (await wantedAllow()).filter((rule) => !current.includes(rule));
  if (missingAllow.length > 0) {
    const permissions = isObject(settings.permissions) ? { ...settings.permissions } : {};
    permissions.allow = [...current, ...missingAllow];
    settings.permissions = permissions;
  }
  mkdirSync(dirname(SETTINGS), { recursive: true });
  writeFileSync(SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
}
