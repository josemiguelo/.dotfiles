// What the tmux commands in ~/.local/bin, and the commands that open tmux
// sessions, share in-process (one command never starts another where an
// import does): tmux with this process's environment, the server started
// from $HOME, the server's own directory, going to a session, and opening
// workmux worktrees.
import { existsSync, readlinkSync, realpathSync } from "node:fs";
import { run } from "#terminal";

/** argv[0] found on PATH as it is now: Bun.spawn would search the PATH the script started with. */
const resolve = (argv: string[]) => [Bun.which(argv[0], { PATH: process.env.PATH }) ?? argv[0], ...argv.slice(1)];

/**
 * argv with its stdout captured (trailing newlines dropped) and its stderr
 * dropped; a missing command is exit 127. cwd defaults to this process's.
 */
export async function capture(argv: string[], { cwd }: { cwd?: string } = {}) {
  try {
    const proc = Bun.spawn(resolve(argv), { cwd, env: process.env, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    return { code, out: out.replace(/\n+$/, "") };
  } catch {
    return { code: 127, out: "" };
  }
}

/** tmux args, captured. */
export const tmux = (...args: string[]) => capture(["tmux", ...args]);

/**
 * The server inherits its cwd from whatever process first spawns it, not from
 * new-session's -c, and keeps it for life. Started in a folder that's later
 * deleted (a worktree), tmux 3.7 ignores -c and opens every new pane there.
 * So a fresh server starts from $HOME. exit-empty is on by default, so the
 * _bootstrap session must stay to keep an otherwise-empty server alive;
 * tmux-attach and tmux-session-cycle hide it. True when it started one.
 */
export async function startServerFromHome() {
  if ((await tmux("list-sessions")).code === 0) return false;
  await capture(["tmux", "new-session", "-d", "-s", "_bootstrap"], { cwd: process.env.HOME });
  return true;
}

/**
 * startServerFromHome, and when a server already runs from a deleted folder,
 * a warning that says so: only restarting it fixes that. For what starts tmux
 * (tmux-ensure-server, #home-session).
 */
export async function ensureServer() {
  if (await startServerFromHome()) return;
  const dir = await serverCwd();
  if (dir?.endsWith(" (deleted)")) {
    console.warn(
      `tmux: the server runs from a deleted folder (${dir.slice(0, -" (deleted)".length)}), so new panes ignore -c; restart it (tmux kill-server ends every session)`,
    );
  }
}

/**
 * The running server's own working directory; undefined when no server runs.
 * On Linux a deleted one ends with the kernel's " (deleted)".
 */
export async function serverCwd() {
  const { code, out: pid } = await tmux("display-message", "-p", "#{pid}");
  if (code !== 0 || !pid) return undefined;
  if (existsSync(`/proc/${pid}`)) return readlinkSync(`/proc/${pid}/cwd`);
  // macOS: no /proc. lsof's -Fn prints the path on its "n" line.
  const lsof = await capture(["lsof", "-a", "-p", pid, "-d", "cwd", "-Fn"]);
  return lsof.out
    .split("\n")
    .filter((line) => line.startsWith("n"))
    .map((line) => line.slice(1))
    .join("\n");
}

/**
 * Switches the current client to target. From inside a floating scratch
 * session (the popup), switches the client that OPENED the popup instead and
 * closes the popup, so the scratchpad isn't hijacked into another session.
 * Outside tmux (a login shell, kitty's overlay), a plain attach. Returns the
 * attach's or switch's exit code.
 */
export async function goto(target: string) {
  if (!target) return 0;
  if (!process.env.TMUX) return run(["tmux", "attach-session", "-t", target]);

  const current = (await tmux("display-message", "-p", "#S")).out;
  if (!current.startsWith("floating-")) return run(["tmux", "switch-client", "-t", target]);

  // @floating_target_client is captured by the plugin when the popup opens.
  const outer = (await tmux("show", "-gv", "@floating_target_client")).out;
  if (outer) await tmux("switch-client", "-c", outer, "-t", target);
  // Close the popup by detaching its client explicitly. From a run-shell
  // subprocess the "current client" is ambiguous, so find the client attached
  // to this floating session (the popup) by name rather than relying on it.
  const popup = (await tmux("list-clients", "-t", current, "-F", "#{client_name}")).out.split("\n")[0];
  if (popup) await tmux("detach-client", "-t", popup);
  return 0;
}

/**
 * The current directory as the shell that started this names it: $PWD, when
 * it's still this directory (it keeps a symlinked path), else the real path.
 */
export function cwd() {
  const pwd = process.env.PWD;
  try {
    if (pwd && realpathSync(pwd) === process.cwd()) return pwd;
  } catch {
    // $PWD is gone.
  }
  return process.cwd();
}

/** s quoted for a POSIX shell, bare when it's safe as it is (as bash's printf %q). */
export const shQuote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`);

/**
 * workmux reads a project's .workmux.yaml from the cwd upward, so from a
 * folder of worktrees (all_worktrees/, the picker's usual cwd) it would miss
 * the worktree's own file and create the global config's windows. For one
 * name that is a worktree of this repo with its own file, that file. The
 * worktree is found the way the picker lists them, from git. Anything else
 * (several names, flags, no such worktree) gives undefined.
 */
async function worktreeConfig(args: string[]) {
  if (args.length !== 1 || args[0].startsWith("-")) return undefined;
  const { out } = await capture(["git", "worktree", "list", "--porcelain"]);
  for (const line of out.split("\n")) {
    if (!line.startsWith("worktree ")) continue;
    const path = line.slice("worktree ".length);
    if (path.split("/").pop() !== args[0]) continue;
    return existsSync(`${path}/.workmux.yaml`) ? `${path}/.workmux.yaml` : undefined;
  }
  return undefined;
}

/**
 * Opens one or more workmux worktrees, in session mode, whether or not this
 * runs inside tmux; args go to `workmux open` as they are, so any of its
 * flags (--continue, --new, several names…) work too. Returns its exit code;
 * 1 without args.
 */
export async function workmuxOpen(args: string[]) {
  if (args.length === 0) return 1;

  // The first new-session below would root a fresh server's cwd wherever this
  // runs from.
  await startServerFromHome();

  const cfg = await worktreeConfig(args);
  const open = ["workmux", "open", "-s", ...(cfg ? ["--config", cfg] : []), ...args];

  // -s forces session mode regardless of any stale per-worktree mode workmux
  // may have stored. Inside tmux, hand straight to it. Outside tmux, workmux
  // needs the tmux backend, so enter tmux via a throwaway session that runs
  // the open; workmux switches this client into the worktree's session and
  // the throwaway session ends when the open returns. Dropping stdout drops
  // the success banner, so we land straight in the session. Each arg is
  // quoted in the throwaway session's shell command, since args can contain
  // spaces or shell metacharacters.
  if (process.env.TMUX) return run(open, { stdout: "ignore" });
  return run(["tmux", "new-session", "-s", `wmboot-${process.pid}`, "-c", cwd(), `${open.map(shQuote).join(" ")} >/dev/null`]);
}
