// tmux-session-cycle next|prev: switches to the next or previous real tmux
// session (tmux.conf's prefix + ( and )), skipping the per-session floating
// scratch sessions (floating-<session_name>, made by
// tmux-floating-scratchpad) and the _bootstrap session that pins the server's
// cwd to $HOME.
import { goto, tmux } from "#tmux/session";

/**
 * The session to go to from current, in sessions: the next or previous one,
 * wrapping around; the first when current isn't among them (a floating or
 * bootstrap session); undefined when there are none.
 */
export function nextTarget(sessions: string[], direction: string, current: string) {
  if (sessions.length === 0) return undefined;
  const i = sessions.indexOf(current);
  if (i === -1) return sessions[0];
  const step = direction === "next" ? 1 : -1;
  return sessions[(i + step + sessions.length) % sessions.length];
}

if (import.meta.main) {
  const current = (await tmux("display-message", "-p", "#S")).out;
  const sessions = (await tmux("list-sessions", "-F", "#S")).out
    .split("\n")
    .filter((name) => name && !name.startsWith("floating-") && name !== "_bootstrap");
  const target = nextTarget(sessions, process.argv[2] ?? "", current);
  process.exit(target === undefined ? 0 : await goto(target));
}
