// Prints the running tmux server's own working directory; exits 1 when no
// server is running. A server keeps the directory it was started from for
// life, and once that directory is deleted tmux 3.7 ignores -c: every new pane
// opens in the deleted directory. On Linux a deleted one prints with the
// kernel's " (deleted)" suffix. Used by the loadout sessions' "finish a
// feature" check (loadout-hq's docs/worktrees.md); tmux-ensure-server's
// warning reads it in-process (#tmux/session's serverCwd).
import { serverCwd } from "#tmux/session";

if (import.meta.main) {
  const cwd = await serverCwd();
  if (cwd === undefined) process.exit(1);
  console.log(cwd);
}
