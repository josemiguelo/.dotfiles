// What herdr-settings.ts takes: compile runs this file, so nothing else goes in it.
export type Options = {
  /** false: no anonymous usage data (the app sends it when this is absent). */
  telemetry?: boolean;
  /** "auto", "notify" or "off": "off" for an app a package manager updates (a Homebrew cask), as Herdr advises. */
  updates?: "auto" | "notify" | "off";
  /** The terminal font's family. */
  font?: string;
  /** The terminal font's size, in points. */
  fontSize?: number;
};

const KEYS = ["telemetry", "updates", "font", "fontSize"];

export function validate(options: Options) {
  const given = Object.keys(options);
  const unknown = given.filter((key) => !KEYS.includes(key));
  if (unknown.length > 0) return `unknown option ${unknown.join(", ")} (it takes ${KEYS.join(", ")})`;
  if (given.length === 0) return "sets nothing: give it at least one of " + KEYS.join(", ");
  if (options.telemetry !== undefined && typeof options.telemetry !== "boolean") return "telemetry is true or false";
  if (options.updates !== undefined && !["auto", "notify", "off"].includes(options.updates)) return 'updates is "auto", "notify" or "off"';
  if (options.font !== undefined && (typeof options.font !== "string" || options.font === "")) return "font is a family name";
  if (options.fontSize !== undefined && !(typeof options.fontSize === "number" && options.fontSize > 0)) return "fontSize is a number above 0";
  return undefined;
}
