// herdr-settings (../herdr.loadout.ts): the keys of the Herdr app's
// settings.json a machine chooses, each written on its own. The app writes the
// same file (the zoom, sounds and what Settings changes), so chezmoi doesn't
// own it: every other key is left as it is. A running app may rewrite the file
// from what it holds, so a change shows from its next start.
//
// ~/.config/herdr-app, or the folder $HERDR_APP_HOME names (the app's own).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Options } from "./herdr-settings.rules.ts";

const settingsFile = () => `${process.env.HERDR_APP_HOME || `${process.env.HOME}/.config/herdr-app`}/settings.json`;

/** The settings.json keys the options ask for. */
function wanted(options: Options): Record<string, unknown> {
  const keys: Record<string, unknown> = {};
  if (options.telemetry !== undefined) keys.telemetry = options.telemetry;
  if (options.updates !== undefined) keys.updates = options.updates;
  if (options.font !== undefined) keys.font = options.font;
  if (options.fontSize !== undefined) keys.font_size = options.fontSize;
  return keys;
}

/** The settings file's object; {} when there's no file yet. */
function read(file: string): Record<string, unknown> {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return {};
  }
  const settings = JSON.parse(text);
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
    throw new Error(`${file} is not a JSON object`);
  }
  return settings;
}

const missing = (settings: Record<string, unknown>, keys: Record<string, unknown>) => Object.keys(keys).filter((key) => settings[key] !== keys[key]);

export async function check(options: Options) {
  const keys = wanted(options);
  const wrong = missing(read(settingsFile()), keys);
  for (const key of wrong) console.warn(`herdr-settings: ${key} isn't ${JSON.stringify(keys[key])}`);
  return wrong.length === 0;
}

export async function install(options: Options) {
  const file = settingsFile();
  const keys = wanted(options);
  const settings = read(file);
  for (const key of missing(settings, keys)) settings[key] = keys[key];
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}
