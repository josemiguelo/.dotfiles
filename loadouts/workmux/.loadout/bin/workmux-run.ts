// workmux-run open|add [args]: `workmux open` and `workmux add` as the shell's
// workmux() (workmux.plugin.zsh) runs them, with the real workmux.
//
// In tmux or a Rex terminal, `open` and `add` only need -s. Anywhere else the
// backend is tmux, and `workmux add`/`open` both refuse session mode outside it
// ("Session mode ... only supported with tmux"):
// - open: outside both, hand off to tmux-workmux-open (shared with the
//   tmux-attach picker), which bootstraps into tmux to run it.
// - add: outside both, do the slow part (checkout, hooks, file ops) headless
//   under a gum spinner first -- headless needs no backend at all, sidestepping
//   the error entirely -- then hand off the same way.
import { gum } from "#gum";

const HOME = process.env.HOME!;
const OPEN = `${HOME}/.local/bin/tmux-workmux-open`;

/** argv on this terminal; its exit code. */
const onTerminal = (argv: string[]) => Bun.spawn(argv, { env: process.env, stdio: ["inherit", "inherit", "inherit"] }).exited;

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
  // default, and matches tmux-workmux-open's same defensive choice.
  if (inMux()) return onTerminal([workmux, "open", "-s", ...configArgs, ...args]);
  return onTerminal([OPEN, ...configArgs, ...args]);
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
  return onTerminal([OPEN, handle]);
}

if (import.meta.main) {
  const [sub, ...args] = process.argv.slice(2);
  const workmux = Bun.which("workmux");
  if (!workmux) {
    process.stderr.write("workmux-run: workmux isn't on PATH\n");
    process.exit(1);
  }
  if (sub === "open") process.exit(await open(workmux, args));
  if (sub === "add") process.exit(await add(workmux, args));
  process.stderr.write("usage: workmux-run open|add [args]\n");
  process.exit(2);
}
