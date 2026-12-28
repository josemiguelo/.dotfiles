// workmux-run open|add [args]: `workmux open` and `workmux add` as the shell's
// workmux() (workmux.plugin.zsh) runs them, with the real workmux.
// In a Herdr terminal (workmux has no Herdr backend) open and add make no tmux
// session: the worktree is made headless and Herdr shows it as a space
// (herdr-open), and remove|rm|merge also close the spaces of what they remove.
//
// In tmux or a Rex terminal, `open` and `add` only need -s. Anywhere else the
// backend is tmux, and `workmux add`/`open` both refuse session mode outside it
// ("Session mode ... only supported with tmux"):
// - open: outside both, #tmux/session's workmuxOpen (tmux-workmux-open's,
//   shared with the tmux-attach picker), which bootstraps into tmux to run it.
// - add: outside both, do the slow part (checkout, hooks, file ops) headless
//   under a gum spinner first -- headless needs no backend at all, sidestepping
//   the error entirely -- then open it the same way.
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { gum } from "#gum";
import { run as onTerminal } from "#terminal";
import { resolveMux } from "#mux";
import { workmuxOpen } from "#tmux/session";

const inMux = () => Boolean(process.env.TMUX || process.env.REX_BLOCK);

/** Whether this terminal is a Herdr one (#mux's rule). One it can't classify isn't: those keep the other paths' behaviour. */
const inHerdr = () => {
  try {
    return resolveMux() === "herdr";
  } catch {
    return false;
  }
};

/** herdr-open by its path, or a message saying it's missing. */
function herdrOpen() {
  const path = Bun.which("herdr-open", { PATH: process.env.PATH ?? "" });
  if (!path) throw new Error("herdr-open isn't on PATH: it comes with the herdr loadout");
  return path;
}

/** Shows a worktree as a Herdr space (herdr-open worktree), shown unless `background`. */
function showInHerdr(path: string, { config, agent, background }: { config?: string; agent?: string; background: boolean }) {
  const args = ["worktree", path, ...(config ? ["--config", config] : []), ...(agent ? ["--agent", agent] : []), ...(background ? [] : ["--select"])];
  return Bun.spawnSync([herdrOpen(), ...args], { env: process.env, stdin: "ignore", stdout: "ignore", stderr: "inherit" }).exitCode;
}

/**
 * `workmux open <name>` in a Herdr terminal: the worktree's space, made if it
 * isn't open and shown (never rebuilt: its tabs may hold work). Herdr has no
 * counterpart for the rest of open's flags (--continue, --new, several names),
 * so any of them is an error that names it, not a quiet drop.
 */
async function openInHerdr(workmux: string, args: string[]) {
  let name: string | undefined;
  let config: string | undefined;
  let background = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "-b" || arg === "--background") background = true;
    else if (arg === "--config") config = args[++i];
    else if (arg.startsWith("-")) throw new Error(`workmux open ${arg} has no Herdr counterpart: only a worktree name, --config and --background do`);
    else if (name) throw new Error(`workmux open ${name} ${arg}: Herdr opens one worktree at a time`);
    else name = arg;
  }
  if (!name) throw new Error("workmux open in Herdr needs a worktree name");
  if (args.includes("--config") && !config) throw new Error("--config needs a file");
  const found = Bun.spawnSync([workmux, "path", name], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  if (found.exitCode !== 0) throw new Error(found.stderr.toString().trim() || `workmux path ${name} failed`);
  return showInHerdr(found.stdout.toString().trim(), { config, background });
}

// workmux finds a project's .workmux.yaml by walking up from the cwd, so it
// only sees a worktree's own file from inside that worktree. From a folder
// of worktrees (no repo above it, e.g. all_worktrees/), the file is missed
// and the global config's windows are used instead. So pass the named
// worktree's file explicitly, unless the caller already gave --config. The
// shell's $PWD, not the resolved cwd: the path the user is in, links kept.
async function open(workmux: string, args: string[]) {
  const first = args[0] ?? "";
  const config = `${process.env.PWD || process.cwd()}/${first}/.workmux.yaml`;
  const configArgs =
    first && !first.startsWith("-") && !args.join(" ").includes("--config") && (await Bun.file(config).exists())
      ? ["--config", config]
      : [];
  // -s forces session mode; safe even though it's already the configured
  // default, and matches workmuxOpen's same defensive choice.
  if (inMux()) return onTerminal([workmux, "open", "-s", ...configArgs, ...args]);
  return workmuxOpen([...configArgs, ...args]);
}

/**
 * `workmux add --headless --json` under a gum spinner: the worktree made with
 * its file operations and hooks, no multiplexer needed. Its receipt's handle
 * and path (when it has one), or the exit status to return. gum runs its arguments as a
 * program: workmux by its path. #gum drops the terminal's answers to gum's
 * exit-time queries, which would otherwise be typed into the new session.
 */
async function headless(workmux: string, args: string[]): Promise<{ handle: string; path?: string } | number> {
  const made = await gum(["spin", "--title", "Creating worktree...", "--show-error", "--", workmux, "add", "--headless", "--json", ...args], {
    capture: true,
  });
  if (made.code !== 0) return made.code;
  let receipt: { handle?: unknown; worktree_path?: unknown } = {};
  try {
    receipt = JSON.parse(made.out);
  } catch {
    // Not JSON: no handle.
  }
  const { handle, worktree_path: path } = receipt;
  if (typeof handle !== "string" || !handle) {
    process.stderr.write(`workmux: couldn't determine the created worktree's handle from: ${made.out}\n`);
    return 1;
  }
  return { handle, path: typeof path === "string" && path ? path : undefined };
}

async function add(workmux: string, args: string[]) {
  if (inMux()) return onTerminal([workmux, "add", "-s", ...args]);
  const made = await headless(workmux, args);
  if (typeof made === "number") return made;
  return workmuxOpen([made.handle]);
}

/**
 * `workmux add` in a Herdr terminal: the worktree made headless, then shown as
 * a space. -a/--agent (one) is the command `<agent>` stands for in the layout,
 * and -b/--background leaves the space unshown; neither goes to the headless
 * add, which takes no agent or mux options. Everything else is workmux's.
 */
async function addInHerdr(workmux: string, args: string[]) {
  const rest: string[] = [];
  let agent: string | undefined;
  let background = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "-a" || arg === "--agent") {
      agent = args[++i];
      if (!agent) throw new Error(`${arg} needs an agent`);
    } else if (arg === "-b" || arg === "--background") background = true;
    else rest.push(arg);
  }
  const made = await headless(workmux, rest);
  if (typeof made === "number") return made;
  if (!made.path) throw new Error(`workmux's receipt for '${made.handle}' has no worktree_path`);
  return showInHerdr(made.path, { agent, background });
}

/**
 * `workmux remove|rm|merge` in a Herdr terminal. workmux closes a removed
 * worktree's tmux window or session itself, but knows nothing of Herdr, so the
 * spaces are closed here: the project's worktrees are listed before, and each
 * one gone afterwards has its space closed (herdr-open close --if-open, by the
 * label "<project> <worktree>": git can't name a worktree that's gone). A
 * worktree that is kept (merge_keep) keeps its space. Calls that don't come
 * through the shell's workmux() (Neovim tasks) close nothing.
 */
async function remove(workmux: string, sub: string, args: string[]) {
  const listed = Bun.spawnSync([workmux, "list", "--json"], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  let before: { project: string; path: string }[] = [];
  try {
    if (listed.exitCode === 0) {
      before = (JSON.parse(listed.stdout.toString()) as { project?: string; path?: string; is_main?: boolean }[])
        .filter((w) => !w.is_main && typeof w.project === "string" && typeof w.path === "string")
        .map((w) => ({ project: w.project!, path: w.path! }));
    }
  } catch {
    // Not JSON: nothing to close; the command says what's wrong itself.
  }
  const code = await onTerminal([workmux, sub, ...args]);
  const gone = before.filter((w) => !existsSync(w.path));
  if (gone.length === 0) return code;
  const herdrOpen = Bun.which("herdr-open", { PATH: process.env.PATH ?? "" });
  if (!herdrOpen) {
    process.stderr.write("workmux-run: herdr-open isn't on PATH: the removed worktrees' Herdr spaces stay open\n");
    return code || 1;
  }
  for (const w of gone) {
    // Removing the worktree this ran from deletes the cwd, and Bun in
    // herdr-open refuses to start in a deleted folder; close takes a label, so
    // run it from $HOME.
    const closed = Bun.spawnSync([herdrOpen, "close", "--label", `${w.project} ${basename(w.path)}`, "--if-open"], {
      cwd: process.env.HOME || "/",
      env: process.env,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "inherit",
    });
    if (closed.exitCode !== 0) return code || closed.exitCode;
  }
  return code;
}

if (import.meta.main) {
  const [sub, ...args] = process.argv.slice(2);
  const workmux = Bun.which("workmux", { PATH: process.env.PATH ?? "" });
  if (!workmux) {
    process.stderr.write("workmux-run: workmux isn't on PATH\n");
    process.exit(1);
  }
  try {
    if (sub === "open") process.exit(await (inHerdr() ? openInHerdr(workmux, args) : open(workmux, args)));
    if (sub === "add") process.exit(await (inHerdr() ? addInHerdr(workmux, args) : add(workmux, args)));
  } catch (error) {
    process.stderr.write(`workmux-run: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
  if (sub === "remove" || sub === "rm" || sub === "merge") process.exit(await remove(workmux, sub, args));
  process.stderr.write("usage: workmux-run open|add|remove|rm|merge [args]\n");
  process.exit(2);
}
