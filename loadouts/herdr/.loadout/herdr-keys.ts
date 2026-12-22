// herdr-keys (../herdr.loadout.ts): the chords of the Herdr app's keys.json
// "global" section a machine chooses, each written on its own. The file is the
// person's once it has any edit: Herdr then stops giving it new default
// shortcuts, so this adds only the chords named and leaves every other key as
// it is. It refuses to make the file: a keys.json holding only these chords
// would replace all of Herdr's defaults, so the app has to have written its
// own first (it does on first start).
//
// ~/.config/herdr-app, or the folder $HERDR_APP_HOME names (the app's own).
import { readFileSync, writeFileSync } from "node:fs";
import type { Options } from "./herdr-keys.rules.ts";

const keysFile = () => `${process.env.HERDR_APP_HOME || `${process.env.HOME}/.config/herdr-app`}/keys.json`;

/** keys.json's object. It must exist: Herdr writes it on first start. */
function read(file: string): Record<string, unknown> {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`${file} doesn't exist: start Herdr once, it writes the default keys there`);
  }
  const keys = JSON.parse(text);
  if (typeof keys !== "object" || keys === null || Array.isArray(keys)) throw new Error(`${file} is not a JSON object`);
  return keys;
}

/** The "global" section, {} when the file has none. */
function globalOf(keys: Record<string, unknown>, file: string): Record<string, unknown> {
  const global = keys.global ?? {};
  if (typeof global !== "object" || global === null || Array.isArray(global)) throw new Error(`${file}: "global" is not an object`);
  return global as Record<string, unknown>;
}

const missing = (global: Record<string, unknown>, wanted: Record<string, string>) => Object.keys(wanted).filter((chord) => global[chord] !== wanted[chord]);

export async function check(options: Options) {
  const file = keysFile();
  const wrong = missing(globalOf(read(file), file), options.global);
  for (const chord of wrong) console.warn(`herdr-keys: ${chord} isn't ${JSON.stringify(options.global[chord])}`);
  return wrong.length === 0;
}

export async function install(options: Options) {
  const file = keysFile();
  const keys = read(file);
  const global = globalOf(keys, file);
  for (const chord of missing(global, options.global)) global[chord] = options.global[chord];
  keys.global = global;
  writeFileSync(file, `${JSON.stringify(keys, null, 2)}\n`);
}
