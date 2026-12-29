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
// - ~/.config/herdr-app and ~/.config/herdr-core (read_file) for Herdr config.
// - Homebrew's prefix (read_file), on Linux ~/.local/share/herdr-app (read_file),
//   and ~/.local/share/loadout/bin (write_file) so sandboxed shells see Homebrew
//   tools (workmux, jq, yq), herdr-app's symlink target, and loadout's bun wrapper
//   instead of failing with `command not found` or `read-only file system`.
// - command(hc) and command(herdr-app) so unsandboxed Herdr calls work across
//   any repo without repeated prompts.
//
// permissions.ask guards command(hc server stop) and command(hc server restart)
// so allowing hc globally still prompts before affecting every live terminal.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { brewPrefix } from "#brew";

const HOME = process.env.HOME!;
const SETTINGS = `${HOME}/.gemini/antigravity-cli/settings.json`;
const WANTED: Record<string, unknown> = {
  agentMode: "auto",
  enableTerminalSandbox: true,
};
const WANTED_ASK = ["command(hc server stop)", "command(hc server restart)"];

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

async function wantedAllow(): Promise<string[]> {
  const rules = [
    `read_file(${await brewPrefix()})`,
    `read_file(${HOME}/.config/herdr-app)`,
    `read_file(${HOME}/.config/herdr-core)`,
    `write_file(${HOME}/.local/share/loadout/bin)`,
  ];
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

function permissionList(settings: JsonObject, key: "allow" | "ask"): string[] {
  if (settings.permissions === undefined) return [];
  if (!isObject(settings.permissions)) throw new Error(`${SETTINGS}: "permissions" is not an object`);
  const list = settings.permissions[key];
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw new Error(`${SETTINGS}: "permissions.${key}" is not an array`);
  return list as string[];
}

const missingKeys = (settings: JsonObject) =>
  Object.keys(WANTED).filter((key) => settings[key] !== WANTED[key]);

export async function check() {
  const settings = read();
  const keys = missingKeys(settings);
  const currentAllow = permissionList(settings, "allow");
  const currentAsk = permissionList(settings, "ask");
  const missingAllow = (await wantedAllow()).filter((rule) => !currentAllow.includes(rule));
  const missingAsk = WANTED_ASK.filter((rule) => !currentAsk.includes(rule));
  for (const key of keys) console.warn(`agy-settings: ${key} isn't ${JSON.stringify(WANTED[key])}`);
  for (const rule of missingAllow) console.warn(`agy-settings: permissions.allow missing ${JSON.stringify(rule)}`);
  for (const rule of missingAsk) console.warn(`agy-settings: permissions.ask missing ${JSON.stringify(rule)}`);
  return keys.length === 0 && missingAllow.length === 0 && missingAsk.length === 0;
}

export async function install() {
  const settings = read();
  for (const key of missingKeys(settings)) settings[key] = WANTED[key];
  const currentAllow = permissionList(settings, "allow");
  const currentAsk = permissionList(settings, "ask");
  const missingAllow = (await wantedAllow()).filter((rule) => !currentAllow.includes(rule));
  const missingAsk = WANTED_ASK.filter((rule) => !currentAsk.includes(rule));
  if (missingAllow.length > 0 || missingAsk.length > 0) {
    const permissions = isObject(settings.permissions) ? { ...settings.permissions } : {};
    if (missingAllow.length > 0) permissions.allow = [...currentAllow, ...missingAllow];
    if (missingAsk.length > 0) permissions.ask = [...currentAsk, ...missingAsk];
    settings.permissions = permissions;
  }
  mkdirSync(dirname(SETTINGS), { recursive: true });
  writeFileSync(SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
}
