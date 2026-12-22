// What herdr-keys.ts takes: compile runs this file, so nothing else goes in it.
export type Options = {
  /** keys.json's "global" section: chord to command, e.g. { "cmd-shift-s": "mod.open:scratch" }. */
  global: Record<string, string>;
};

export function validate(options: Options) {
  const given = Object.keys(options);
  const unknown = given.filter((key) => key !== "global");
  if (unknown.length > 0) return `unknown option ${unknown.join(", ")} (it takes global)`;
  const global = options.global;
  if (typeof global !== "object" || global === null || Array.isArray(global)) return "global is an object of chord to command";
  if (Object.keys(global).length === 0) return "global sets nothing: give it at least one chord";
  for (const [chord, command] of Object.entries(global)) {
    if (chord === "" || typeof command !== "string" || command === "") return `${JSON.stringify(chord)}: a chord and a command, both non-empty`;
  }
  return undefined;
}
