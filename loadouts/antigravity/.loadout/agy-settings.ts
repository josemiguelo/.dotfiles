// agy-settings (../antigravity.loadout.ts): the keys of Antigravity CLI's
// ~/.gemini/antigravity-cli/settings.json that every machine sets, each
// written on its own. agy and Omarchy write to the same file (altScreenMode,
// theme, model, permissions), so chezmoi doesn't own it: every other key is
// left as it is.
//
// enableTerminalSandbox: false disables the OS-level terminal sandbox (Linux
// namespaces / macOS Seatbelt), whose unmapped root UID, masked ~/.ssh and
// ~/.config, and isolated network break git push/fetch, herdr-app, tmux and
// chezmoi on their first attempt.
//
// agentMode: "accept-edits" pairs with it: "auto" (the default on personal
// accounts) turns the terminal sandbox back on, while "accept-edits" keeps the
// sandbox off, auto-approves workspace file edits and lets explicit allow/ask/
// deny rules govern commands.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const SETTINGS = `${process.env.HOME}/.gemini/antigravity-cli/settings.json`;
const WANTED: Record<string, unknown> = {
  agentMode: "accept-edits",
  enableTerminalSandbox: false,
};

/** The settings file's object; {} when there's no file yet. */
function read(): Record<string, unknown> {
  let text: string;
  try {
    text = readFileSync(SETTINGS, "utf8");
  } catch (error: any) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
  const settings = JSON.parse(text);
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
    throw new Error(`${SETTINGS} is not a JSON object`);
  }
  return settings;
}

const missing = (settings: Record<string, unknown>) =>
  Object.keys(WANTED).filter((key) => settings[key] !== WANTED[key]);

export async function check() {
  const keys = missing(read());
  for (const key of keys) console.warn(`agy-settings: ${key} isn't ${JSON.stringify(WANTED[key])}`);
  return keys.length === 0;
}

export async function install() {
  const settings = read();
  for (const key of missing(settings)) settings[key] = WANTED[key];
  mkdirSync(dirname(SETTINGS), { recursive: true });
  writeFileSync(SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
}
