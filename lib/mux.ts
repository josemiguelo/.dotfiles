// Which multiplexer owns the terminal a command runs in: the one place that
// reads the terminals' own environment markers, so a command and a script ask
// here and never repeat the rule.
//
//   LOADOUT_MUX=tmux|rex|herdr  wins when set, and is what an error asks for
//   $TMUX                       tmux: the innermost layer (tmux inside Rex or
//                               kitty has the outer marker too)
//   $HC_TERMINAL_ID             herdr (set in every herdr-core terminal)
//   $REX_BLOCK                  rex
//   $KITTY_WINDOW_ID            tmux: kitty has no sessions of its own, and
//                               tmux is what it runs
//
// Two outer markers at once (a kitty window started from Rex inherits Rex's),
// or none (ssh, Terminal.app, an editor's terminal), is an error: no guess.

export const MUXES = ["tmux", "rex", "herdr"] as const;
export type Mux = (typeof MUXES)[number];

type Env = Record<string, string | undefined>;

/** The terminal isn't a known one, or is two: what to set is in the message. */
export class MuxError extends Error {}

/** The outer markers, in the order they're listed in errors. */
const OUTER: { variable: string; mux: Mux; what: string }[] = [
  { variable: "HC_TERMINAL_ID", mux: "herdr", what: "a Herdr terminal" },
  { variable: "REX_BLOCK", mux: "rex", what: "a Rex terminal" },
  { variable: "KITTY_WINDOW_ID", mux: "tmux", what: "a kitty window" },
];

const HINT = `set LOADOUT_MUX to ${MUXES.join(", ")}`;

/** The multiplexer `env` (default: this process's) is in; throws MuxError when it's none or unclear. */
export function resolveMux(env: Env = process.env): Mux {
  const forced = env.LOADOUT_MUX;
  if (forced) {
    if ((MUXES as readonly string[]).includes(forced)) return forced as Mux;
    throw new MuxError(`LOADOUT_MUX=${forced} isn't one of ${MUXES.join(", ")}`);
  }
  if (env.TMUX) return "tmux";
  const found = OUTER.filter((m) => env[m.variable]);
  if (found.length === 1) return found[0]!.mux;
  if (found.length === 0) throw new MuxError(`this terminal isn't tmux, Rex, Herdr or a kitty window: ${HINT}`);
  throw new MuxError(`this terminal looks like ${found.map((m) => `${m.what} ($${m.variable})`).join(" and ")}: ${HINT}`);
}
