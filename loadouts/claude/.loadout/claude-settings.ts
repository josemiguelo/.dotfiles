// claude-settings (../claude.loadout.ts): the keys of Claude Code's
// ~/.claude/settings.json that every machine sets, each written on its own.
// Claude writes to the same file (the theme, the model, workmux setup's
// hooks), so chezmoi doesn't own it: every other key is left as it is.
//
// cleanupPeriodDays: how long Claude keeps a conversation's transcript. The
// loadout sessions that run claude (start-dotfiles-change -a claude) are found
// again by name (its --name and --resume), so their history is kept
// for 180 days, not the default 30.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const SETTINGS = `${process.env.HOME}/.claude/settings.json`;
const WANTED: Record<string, unknown> = { cleanupPeriodDays: 180 };

/** The settings file's object; {} when there's no file yet. */
function read(): Record<string, unknown> {
  let text: string;
  try {
    text = readFileSync(SETTINGS, "utf8");
  } catch {
    return {};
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
  for (const key of keys) console.warn(`claude-settings: ${key} isn't ${JSON.stringify(WANTED[key])}`);
  return keys.length === 0;
}

export async function install() {
  const settings = read();
  for (const key of missing(settings)) settings[key] = WANTED[key];
  mkdirSync(dirname(SETTINGS), { recursive: true });
  writeFileSync(SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
}
