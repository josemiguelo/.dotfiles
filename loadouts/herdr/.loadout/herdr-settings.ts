// herdr-settings (../herdr.loadout.ts): the keys of the Herdr app's
// settings.json a machine chooses, merged leaf-by-leaf. The app writes the same
// file (zoom, sounds and what Settings changes), so chezmoi doesn't own it:
// every unmanaged key, sound entry and layout option is left as it is. A
// running app may rewrite the file from what it holds, so a change shows from
// its next start.
//
// ~/.config/herdr-app, or the folder $HERDR_APP_HOME names (the app's own).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Options } from "./herdr-settings.rules.ts";

const settingsFile = () => `${process.env.HERDR_APP_HOME || `${process.env.HOME}/.config/herdr-app`}/settings.json`;

type JsonObject = Record<string, unknown>;
type Mismatch = { path: string; expected: unknown };

const isPlainObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/** The settings.json tree the options ask for. */
function wanted(options: Options): JsonObject {
  const keys: JsonObject = {};
  if (options.telemetry !== undefined) keys.telemetry = options.telemetry;
  if (options.updates !== undefined) keys.updates = options.updates;
  if (options.font !== undefined) keys.font = options.font;
  if (options.uiFont !== undefined) keys.ui_font = options.uiFont;
  if (options.fontSize !== undefined) keys.font_size = options.fontSize;
  if (options.fontLigatures !== undefined) keys.font_ligatures = options.fontLigatures;
  if (options.zoom !== undefined) keys.zoom = options.zoom;
  if (options.sounds !== undefined) {
    const sounds: JsonObject = {};
    if (options.sounds.enabled !== undefined) sounds.enabled = options.sounds.enabled;
    if (options.sounds.done !== undefined) sounds.done = options.sounds.done;
    if (options.sounds.blocked !== undefined) sounds.blocked = options.sounds.blocked;
    keys.sounds = sounds;
  }
  if (options.terminalRtl !== undefined) keys.terminal_rtl = options.terminalRtl;
  if (options.terminalLineHeight !== undefined) keys.terminal_line_height = options.terminalLineHeight;
  if (options.terminalCellWidth !== undefined) keys.terminal_cell_width = options.terminalCellWidth;
  if (options.terminalScrollSpeed !== undefined) keys.terminal_scroll_speed = options.terminalScrollSpeed;
  if (options.minimumContrast !== undefined) keys.minimum_contrast = options.minimumContrast;
  if (options.followDesktopWallpaper !== undefined) keys.follow_desktop_wallpaper = options.followDesktopWallpaper;
  if (options.layouts !== undefined) {
    const layouts: JsonObject = {};
    for (const [name, entries] of Object.entries(options.layouts)) {
      layouts[name] = { ...entries };
    }
    keys.layouts = layouts;
  }
  return keys;
}

/** The settings file's object; {} when the file doesn't exist yet. */
function read(file: string): JsonObject {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
  const settings = JSON.parse(text);
  if (!isPlainObject(settings)) {
    throw new Error(`${file} is not a JSON object`);
  }
  return settings;
}

/** Values match; Herdr serializes f32 settings (e.g. zoom 0.9 -> 0.8999999761581421), so compare numbers at f32 precision. */
const sameValue = (actual: unknown, expected: unknown) =>
  actual === expected || (typeof actual === "number" && typeof expected === "number" && Math.fround(actual) === Math.fround(expected));

/** Leaf paths whose current value differs from what's wanted. */
function mismatches(current: JsonObject, target: JsonObject, file: string, prefix = ""): Mismatch[] {
  const wrong: Mismatch[] = [];
  for (const [key, expected] of Object.entries(target)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const actual = current[key];
    if (isPlainObject(expected)) {
      if (actual === undefined) {
        wrong.push(...mismatches({}, expected, file, path));
      } else if (isPlainObject(actual)) {
        wrong.push(...mismatches(actual, expected, file, path));
      } else {
        throw new Error(`${file}: ${path} is not a JSON object`);
      }
    } else if (!sameValue(actual, expected)) {
      wrong.push({ path, expected });
    }
  }
  return wrong;
}

/** Merge only wanted leaves into current, preserving all unmanaged keys. */
function merge(current: JsonObject, target: JsonObject, file: string, prefix = "") {
  for (const [key, expected] of Object.entries(target)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const actual = current[key];
    if (isPlainObject(expected)) {
      if (actual === undefined) {
        const next: JsonObject = {};
        merge(next, expected, file, path);
        current[key] = next;
      } else if (isPlainObject(actual)) {
        merge(actual, expected, file, path);
      } else {
        throw new Error(`${file}: ${path} is not a JSON object`);
      }
    } else {
      current[key] = expected;
    }
  }
}

export async function check(options: Options) {
  const file = settingsFile();
  const wrong = mismatches(read(file), wanted(options), file);
  for (const { path, expected } of wrong) console.warn(`herdr-settings: ${path} isn't ${JSON.stringify(expected)}`);
  return wrong.length === 0;
}

export async function install(options: Options) {
  const file = settingsFile();
  const settings = read(file);
  merge(settings, wanted(options), file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}
