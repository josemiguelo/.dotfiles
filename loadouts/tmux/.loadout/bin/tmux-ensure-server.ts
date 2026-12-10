// Starts the tmux server from $HOME when none is running, so it can't end up
// rooted in a folder that's later deleted (a worktree): from then on tmux
// ignores -c and opens every new pane in the deleted folder. The _bootstrap
// session keeps the server alive (exit-empty is on by default); tmux-attach
// and tmux-session-cycle hide it. When a server is already running from a
// deleted folder, it says so: only restarting it fixes that.
//
// Called before starting tmux by the zsh tmux function (plugins/tmux) and
// Neovim's PersistedTerm. tmux-attach, tmux-workmux-open and the Claude
// session launchers (#home-session) do the same in-process (#tmux/session's
// startServerFromHome and ensureServer).
import { ensureServer } from "#tmux/session";

if (import.meta.main) await ensureServer();
