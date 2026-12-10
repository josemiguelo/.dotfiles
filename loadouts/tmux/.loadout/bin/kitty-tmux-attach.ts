// Runs the tmux-attach picker in a kitty overlay (see kitty.conf's
// ctrl+cmd+a). Like workmux-dashboard, it puts ~/.local/bin and Homebrew on
// PATH, as a login shell would: kitty's launch environment has neither
// (brew-prefix.sh). The overlay always attaches itself: TMUX stays unset, so
// the picker runs a plain attach-session here. Setting TMUX would make it
// switch the most recently used client, which can be another kitty tab.
// Inside tmux, prefix + A is the picker that switches the client you're
// using. The listing starts from the directory of the tmux pane in the window
// the shortcut was pressed in, and falls back to the overlay's own directory
// when that window isn't running tmux.
import { attach } from "#tmux/attach";
import { cwd } from "#cwd";
import { capture, tmux } from "#tmux/session";

/** Every foreground process pid in kitty's `@ ls` JSON, wherever it nests. */
function foregroundPids(node: unknown, pids = new Set<string>()) {
  if (Array.isArray(node)) for (const item of node) foregroundPids(item, pids);
  else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "foreground_processes" && Array.isArray(value)) {
        for (const proc of value) if (proc?.pid !== undefined) pids.add(String(proc.pid));
      }
      foregroundPids(value, pids);
    }
  }
  return pids;
}

/**
 * The current path of the tmux pane shown in the overlay's parent window,
 * when that window runs a tmux client; "" otherwise. tmux can't tell which
 * window this is: kitty consumes the shortcut before tmux sees it, so tmux's
 * "current" client is whichever one was used last. So ask kitty which
 * processes the parent window runs, and find the tmux client among them by
 * its pid.
 */
export async function parentPanePath() {
  const ls = await capture(["kitty", "@", "ls", "--match", "state:overlay_parent"]);
  if (ls.code !== 0) return "";
  let pids: Set<string>;
  try {
    pids = foregroundPids(JSON.parse(ls.out));
  } catch {
    return "";
  }
  if (pids.size === 0) return "";

  const clients = await tmux("list-clients", "-F", "#{client_pid} #{client_tty}");
  if (clients.code !== 0) return "";
  const tty = clients.out
    .split("\n")
    .map((line) => line.split(" "))
    .find(([pid]) => pids.has(pid))?.[1];
  if (!tty) return "";

  return (await tmux("display-message", "-p", "-c", tty, "#{pane_current_path}")).out;
}

if (import.meta.main) {
  const home = process.env.HOME;
  const brew = await capture(["sh", "-c", '. "$1" && printf %s "$BREW_PREFIX"', "sh", `${home}/.local/lib/brew-prefix.sh`]);
  if (brew.code !== 0) throw new Error(`${home}/.local/lib/brew-prefix.sh failed (exit ${brew.code})`);
  process.env.PATH = `${home}/.local/bin:${brew.out}/bin:${process.env.PATH}`;

  // inline asks the picker for a plain fzf that draws here, not fzf-tmux's
  // popup: an option, not an environment variable, so a tmux server started
  // from here doesn't inherit it and draw plain fzf in every popup it opens.
  process.exit(await attach((await parentPanePath()) || cwd(), { inline: true }));
}
