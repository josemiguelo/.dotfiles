// workmux-run open|add [args]: `workmux open` and `workmux add` as the shell's
// workmux() (workmux.plugin.zsh) runs them, with the real workmux.
// workmux-run remove|rm|merge [args]: the same, in a Herdr terminal, where a
// removed worktree's space has to be closed too (see `remove` below).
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
import { workmuxOpen } from "#tmux/session";

const inMux = () => Boolean(process.env.TMUX || process.env.REX_BLOCK);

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

async function add(workmux: string, args: string[]) {
  if (inMux()) return onTerminal([workmux, "add", "-s", ...args]);
  // gum runs its arguments as a program: workmux by its path. #gum drops the
  // terminal's answers to gum's exit-time queries, which would otherwise be
  // typed into the new session.
  const made = await gum(["spin", "--title", "Creating worktree...", "--show-error", "--", workmux, "add", "--headless", "--json", ...args], {
    capture: true,
  });
  if (made.code !== 0) return made.code;
  let handle: unknown;
  try {
    handle = JSON.parse(made.out).handle;
  } catch {
    // Not JSON: no handle.
  }
  if (typeof handle !== "string" || !handle) {
    process.stderr.write(`workmux: couldn't determine the created worktree's handle from: ${made.out}\n`);
    return 1;
  }
  return workmuxOpen([handle]);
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
    const closed = Bun.spawnSync([herdrOpen, "close", "--label", `${w.project} ${basename(w.path)}`, "--if-open"], { env: process.env, stdin: "ignore", stdout: "ignore", stderr: "inherit" });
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
  if (sub === "open") process.exit(await open(workmux, args));
  if (sub === "add") process.exit(await add(workmux, args));
  if (sub === "remove" || sub === "rm" || sub === "merge") process.exit(await remove(workmux, sub, args));
  process.stderr.write("usage: workmux-run open|add|remove|rm|merge [args]\n");
  process.exit(2);
}
