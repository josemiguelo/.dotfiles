// What herdr-settings.ts takes: compile runs this file, so nothing else goes in it.
export type SoundsOptions = {
  /** Whether agent done/blocked alert sounds play. */
  enabled?: boolean;
  /** Custom sound file for finished agents (absolute or relative to ~/.config/herdr-app). */
  done?: string;
  /** Custom sound file for blocked agents (absolute or relative to ~/.config/herdr-app). */
  blocked?: string;
};

export type LayoutOptionValue = string | boolean | number;

export type Options = {
  /** false: no anonymous usage data (the app sends it when this is absent). */
  telemetry?: boolean;
  /** "auto", "notify" or "off": "off" for an app a package manager updates (a Homebrew cask), as Herdr advises. */
  updates?: "auto" | "notify" | "off";
  /** The terminal font's family. */
  font?: string;
  /** The UI font's family. */
  uiFont?: string;
  /** The terminal font's size, in points. */
  fontSize?: number;
  /** Programming ligatures in terminal fonts. */
  fontLigatures?: boolean;
  /** App UI scale factor (0.5 to 3). */
  zoom?: number;
  /** Alert sound keys, merged leaf-by-leaf into settings.json's sounds object. */
  sounds?: SoundsOptions;
  /** Right-to-left text reordering in terminal panes. */
  terminalRtl?: boolean;
  /** Terminal row height multiplier (0.8 to 2). */
  terminalLineHeight?: number;
  /** Terminal column width multiplier (0.8 to 2). */
  terminalCellWidth?: number;
  /** Wheel and trackpad scroll speed multiplier (0.1 to 5). */
  terminalScrollSpeed?: number;
  /** Minimum terminal text contrast ratio (1 to 21; 1 leaves colors unchanged). */
  minimumContrast?: number;
  /** Follow the desktop wallpaper in layouts that support it. */
  followDesktopWallpaper?: boolean;
  /** Per-layout Settings > Look choices, merged leaf-by-leaf under layouts.<name>. */
  layouts?: Record<string, Record<string, LayoutOptionValue>>;
};

const KEYS = [
  "telemetry",
  "updates",
  "font",
  "uiFont",
  "fontSize",
  "fontLigatures",
  "zoom",
  "sounds",
  "terminalRtl",
  "terminalLineHeight",
  "terminalCellWidth",
  "terminalScrollSpeed",
  "minimumContrast",
  "followDesktopWallpaper",
  "layouts",
];

const SOUND_KEYS = ["enabled", "done", "blocked"];

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const inRange = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

export function validate(options: Options) {
  const given = Object.keys(options);
  const unknown = given.filter((key) => !KEYS.includes(key));
  if (unknown.length > 0) return `unknown option ${unknown.join(", ")} (it takes ${KEYS.join(", ")})`;
  if (given.length === 0) return "sets nothing: give it at least one of " + KEYS.join(", ");
  if (options.telemetry !== undefined && typeof options.telemetry !== "boolean") return "telemetry is true or false";
  if (options.updates !== undefined && !["auto", "notify", "off"].includes(options.updates)) return 'updates is "auto", "notify" or "off"';
  if (options.font !== undefined && (typeof options.font !== "string" || options.font === "")) return "font is a family name";
  if (options.uiFont !== undefined && (typeof options.uiFont !== "string" || options.uiFont === "")) return "uiFont is a family name";
  if (options.fontSize !== undefined && !(typeof options.fontSize === "number" && Number.isFinite(options.fontSize) && options.fontSize > 0)) {
    return "fontSize is a number above 0";
  }
  if (options.fontLigatures !== undefined && typeof options.fontLigatures !== "boolean") return "fontLigatures is true or false";
  if (options.zoom !== undefined && !inRange(options.zoom, 0.5, 3)) return "zoom is a number between 0.5 and 3";
  if (options.sounds !== undefined) {
    if (!isPlainObject(options.sounds)) return "sounds is an object";
    const soundKeys = Object.keys(options.sounds);
    const badSound = soundKeys.filter((key) => !SOUND_KEYS.includes(key));
    if (badSound.length > 0) return `unknown sounds option ${badSound.join(", ")} (it takes ${SOUND_KEYS.join(", ")})`;
    if (soundKeys.length === 0) return "sounds sets nothing: give it at least one of " + SOUND_KEYS.join(", ");
    if (options.sounds.enabled !== undefined && typeof options.sounds.enabled !== "boolean") return "sounds.enabled is true or false";
    if (options.sounds.done !== undefined && (typeof options.sounds.done !== "string" || options.sounds.done === "")) {
      return "sounds.done is a non-empty path";
    }
    if (options.sounds.blocked !== undefined && (typeof options.sounds.blocked !== "string" || options.sounds.blocked === "")) {
      return "sounds.blocked is a non-empty path";
    }
  }
  if (options.terminalRtl !== undefined && typeof options.terminalRtl !== "boolean") return "terminalRtl is true or false";
  if (options.terminalLineHeight !== undefined && !inRange(options.terminalLineHeight, 0.8, 2)) {
    return "terminalLineHeight is a number between 0.8 and 2";
  }
  if (options.terminalCellWidth !== undefined && !inRange(options.terminalCellWidth, 0.8, 2)) {
    return "terminalCellWidth is a number between 0.8 and 2";
  }
  if (options.terminalScrollSpeed !== undefined && !inRange(options.terminalScrollSpeed, 0.1, 5)) {
    return "terminalScrollSpeed is a number between 0.1 and 5";
  }
  if (options.minimumContrast !== undefined && !inRange(options.minimumContrast, 1, 21)) {
    return "minimumContrast is a number between 1 and 21";
  }
  if (options.followDesktopWallpaper !== undefined && typeof options.followDesktopWallpaper !== "boolean") {
    return "followDesktopWallpaper is true or false";
  }
  if (options.layouts !== undefined) {
    if (!isPlainObject(options.layouts)) return "layouts is an object";
    const names = Object.keys(options.layouts);
    if (names.length === 0) return "layouts sets nothing: name at least one layout";
    for (const name of names) {
      if (name === "") return "layouts cannot use an empty layout name";
      const entries = options.layouts[name];
      if (!isPlainObject(entries)) return `layouts.${name} is an object`;
      const keys = Object.keys(entries);
      if (keys.length === 0) return `layouts.${name} sets nothing`;
      for (const key of keys) {
        if (key === "") return `layouts.${name} cannot use an empty option name`;
        const val = entries[key];
        const ok = typeof val === "string" || typeof val === "boolean" || (typeof val === "number" && Number.isFinite(val));
        if (!ok) return `layouts.${name}.${key} is a string, boolean or finite number`;
      }
    }
  }
  return undefined;
}
