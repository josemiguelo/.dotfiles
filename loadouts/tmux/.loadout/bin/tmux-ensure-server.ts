// Starts the tmux server from $HOME when none is running, so it can't end up
// rooted in a folder that's later deleted (a worktree): from then on tmux
// ignores -c and opens every new pane in the deleted folder. The _bootstrap
// session keeps the server alive (exit-empty is on by default); tmux-attach
// and tmux-session-cycle hide it. When a server is already running from a
// deleted folder, it says so: only restarting it fixes that.
//
// Called before starting tmux by the zsh tmux function (plugins/tmux), the
// Claude session launchers (#home-session) and Neovim's PersistedTerm.
// tmux-attach and tmux-workmux-open start the server the same way in-process
// (#tmux/session's startServerFromHome).
import { serverCwd, startServerFromHome } from "#tmux/session";

if (import.meta.main && !(await startServerFromHome())) {
  const cwd = await serverCwd();
  if (cwd?.endsWith(" (deleted)")) {
    console.warn(
      `tmux: the server runs from a deleted folder (${cwd.slice(0, -" (deleted)".length)}), so new panes ignore -c; restart it (tmux kill-server ends every session)`,
    );
  }
}
