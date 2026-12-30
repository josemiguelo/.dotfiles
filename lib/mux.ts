// Whether the terminal a command runs in is a Herdr one: the one place that
// reads the terminals' own environment markers, so a command and a script ask
// here and never repeat the rule.
//
//   LOADOUT_MUX=herdr  wins when set, and is what an error asks for
//   $TMUX              not Herdr's: tmux is the innermost layer (tmux inside a
//                      Herdr terminal has Herdr's marker too)
//   $HC_TERMINAL_ID    herdr (set in every herdr-core terminal)
//
// $HC_TERMINAL_ID beside $KITTY_WINDOW_ID (a kitty window started from Herdr
// inherits Herdr's), or no $HC_TERMINAL_ID (kitty, ssh, Terminal.app, an
// editor's terminal), is an error: no guess.

export const MUXES = ["herdr"] as const;
export type Mux = (typeof MUXES)[number];

type Env = Record<string, string | undefined>;

/** The terminal isn't Herdr's, or it's unclear: what to set is in the message. */
export class MuxError extends Error {}

const HINT = `set LOADOUT_MUX to ${MUXES.join(", ")}`;

/** The multiplexer `env` (default: this process's) is in; throws MuxError when it isn't Herdr or is unclear. */
export function resolveMux(env: Env = process.env): Mux {
  const forced = env.LOADOUT_MUX;
  if (forced) {
    if ((MUXES as readonly string[]).includes(forced)) return forced as Mux;
    throw new MuxError(`LOADOUT_MUX=${forced} isn't one of ${MUXES.join(", ")}`);
  }
  if (env.TMUX) throw new MuxError(`this terminal is tmux, not a Herdr terminal: ${HINT}`);
  if (!env.HC_TERMINAL_ID) throw new MuxError(`this is not a Herdr terminal: ${HINT}`);
  if (env.KITTY_WINDOW_ID)
    throw new MuxError(`this terminal looks like a Herdr terminal ($HC_TERMINAL_ID) and a kitty window ($KITTY_WINDOW_ID): ${HINT}`);
  return "herdr";
}
