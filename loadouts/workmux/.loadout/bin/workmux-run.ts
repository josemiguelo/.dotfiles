// workmux-run open|add|remove|rm|merge [args]: what the shell's workmux()
// (workmux.plugin.zsh) runs with the real workmux. workmux only makes, merges
// and removes worktrees (headless); Herdr owns every space and tab shown
// (herdr-open).
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { gum } from "#gum";
import { run as onTerminal } from "#terminal";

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
 * `workmux open <name>`: the worktree's Herdr space, made if it isn't open and
 * shown (never rebuilt: its tabs may hold work). Herdr has no counterpart for
 * the rest of open's flags (--continue, --new, several names), so any of them
 * is an error that names it, not a quiet drop.
 */
async function open(workmux: string, args: string[]) {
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

/**
 * `workmux add --headless --json` under a gum spinner: the worktree made with
 * its file operations and hooks, no multiplexer needed. Its receipt's handle
 * and path (when it has one), or the exit status to return. gum runs its
 * arguments as a program: workmux by its path. #gum drops the terminal's
 * answers to gum's exit-time queries, which would otherwise be typed into the
 * new session.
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

/**
 * `workmux add`: makes the worktree headless, then shows it as a Herdr space.
 * Passing `--headless` explicitly creates the worktree without opening a space
 * (matching what non-interactive callers expect). `-a`/`--agent` is what
 * `<agent>` stands for in the layout, and `-b`/`--background` leaves the space
 * unshown; neither goes to the headless add, which takes no agent or mux
 * options. Everything else is workmux's.
 */
async function add(workmux: string, args: string[]) {
  if (args.includes("--headless")) return onTerminal([workmux, "add", ...args]);
  const rest: string[] = [];
  let agent: string | undefined;
  let background = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "-a" || arg === "--agent") {
      agent = args[++i];
      if (!agent) throw new Error(`${arg} needs an agent`);
    } else if (arg === "-b" || arg === "--background") background = true;
    else if (arg === "--json") continue;
    else rest.push(arg);
  }
  const made = await headless(workmux, rest);
  if (typeof made === "number") return made;
  if (!made.path) throw new Error(`workmux's receipt for '${made.handle}' has no worktree_path`);
  return showInHerdr(made.path, { agent, background });
}

/**
 * `workmux remove|rm|merge`. workmux knows nothing of Herdr, so removed
 * worktrees' spaces are closed here: the project's worktrees are listed before,
 * and each one gone afterwards has its space closed (herdr-open close
 * --if-open, by the label "<project> <worktree>": git can't name a worktree
 * that's gone). A worktree that is kept (merge_keep) keeps its space.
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
  const openBin = Bun.which("herdr-open", { PATH: process.env.PATH ?? "" });
  if (!openBin) {
    process.stderr.write("workmux-run: herdr-open isn't on PATH: the removed worktrees' Herdr spaces stay open\n");
    return code || 1;
  }
  for (const w of gone) {
    // Removing the worktree this ran from deletes the cwd, and Bun in
    // herdr-open refuses to start in a deleted folder; close takes a label, so
    // run it from $HOME.
    const closed = Bun.spawnSync([openBin, "close", "--label", `${w.project} ${basename(w.path)}`, "--if-open"], {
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
  // workmux picks a backend from these. None applies: its worktrees are
  // headless and Herdr shows them. With kitty's, `remove` fails asking kitty
  // for its panes.
  for (const key of ["TMUX", "KITTY_WINDOW_ID", "KITTY_LISTEN_ON", "WORKMUX_BACKEND"]) delete process.env[key];

  const [sub, ...args] = process.argv.slice(2);
  const workmux = Bun.which("workmux", { PATH: process.env.PATH ?? "" });
  if (!workmux) {
    process.stderr.write("workmux-run: workmux isn't on PATH\n");
    process.exit(1);
  }
  try {
    if (sub === "open") process.exit(await open(workmux, args));
    if (sub === "add") process.exit(await add(workmux, args));
  } catch (error) {
    process.stderr.write(`workmux-run: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
  if (sub === "remove" || sub === "rm" || sub === "merge") process.exit(await remove(workmux, sub, args));
  process.stderr.write("usage: workmux-run open|add|remove|rm|merge [args]\n");
  process.exit(2);
}
