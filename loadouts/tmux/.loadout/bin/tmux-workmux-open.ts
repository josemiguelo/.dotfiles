// tmux-workmux-open <name>... [workmux-open-flags]: opens one or more workmux
// worktrees, in session mode, whether or not this runs inside tmux. Args go
// to `workmux open` as they are, so any of its flags (--continue, --new,
// several names…) work too. A fresh server starts from $HOME first, so it
// isn't rooted wherever this runs. For one name that's a worktree of this
// repo with its own .workmux.yaml, that file goes with --config. Shared by
// tmux-attach's worktree picker (in-process, #tmux/session's workmuxOpen) and
// the workmux wrapper function's open/add handling (workmux.plugin.zsh), so
// both get the same server-cwd safety and can't drift apart.
import { workmuxOpen } from "#tmux/session";

if (import.meta.main) process.exit(await workmuxOpen(process.argv.slice(2)));
