// The chezmoi shortcuts (chzdi, chzapnv, chzap, chzad, chzup, chztry, in
// loadouts/chezmoi/.loadout/bin) and dotfiles-worktree-check: where the
// chezmoi source's checkout is, and whether the current directory is in a
// feature worktree of it.
//
// The shortcuts go through `loadout chezmoi`: chezmoi's source is
// .chezmoi-home/, which loadout builds from the tool folders, so loadout
// brings it up to date first and puts what chezmoi writes (add) back in the
// tool folders, where plain chezmoi would write into the build and lose it.
// chezmoi always reads the main checkout, whatever the current directory, so
// inside a feature worktree of it (workmux, all_worktrees/<feature>) the
// read-only ones (chzdi, chzapnv) follow the worktree (loadout --repo), and
// the ones that change things (chzap, chzad, chzup) refuse: a full apply from
// a worktree leaves its new files in $HOME if the feature is abandoned.
// chztry runs a program on the worktree's configs, without applying anything
// to $HOME. loadout, chezmoi and git are the PATH's: these run from the
// interactive shell (and the hook from workmux, started there).
import { realpathSync, rmSync, mkdirSync } from "node:fs";
import { basename } from "node:path";
import { constants } from "node:os";

// Every spawn passes env: process.env. Left to itself, Bun.spawn hands on the
// environment loadout started bun with, BUN_BE_BUN=1 included, and a loadout
// started with that runs as bun.

/** argv's output, trimmed, or undefined when it fails. */
function outputOf(argv: string[], cwd?: string) {
  const p = Bun.spawnSync(argv, { cwd, env: process.env, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  return p.success ? p.stdout.toString().trim() : undefined;
}

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/** The checkout chezmoi's source is in: source-path is the repo's .chezmoiroot folder, not its top. */
export function mainCheckout() {
  const src = outputOf(["chezmoi", "source-path"]);
  return src ? outputOf(["git", "-C", src, "rev-parse", "--show-toplevel"]) : undefined;
}

/**
 * The root of the feature worktree dir is in, or undefined: a git checkout
 * other than the source's that shares the source's repository.
 */
export function featureWorktree(dir = process.cwd()) {
  const top = outputOf(["git", "rev-parse", "--show-toplevel"], dir);
  if (!top) return;
  const src = mainCheckout();
  if (!src || real(top) === real(src)) return;
  const common = outputOf(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], dir);
  const srcCommon = outputOf(["git", "-C", src, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (common && srcCommon && real(common) === real(srcCommon)) return top;
}

/**
 * argv on this terminal, with env: its exit status (128 + the signal's number
 * when one ended it). This process ignores Ctrl-C meanwhile, as a shell does
 * while a command runs: the program decides what it means.
 */
export async function run(argv: string[], env: Record<string, string | undefined> = process.env) {
  const ignore = () => {};
  process.on("SIGINT", ignore);
  process.on("SIGQUIT", ignore);
  try {
    const bin = Bun.which(argv[0], { PATH: env.PATH ?? "" });
    if (!bin) {
      console.error(`${argv[0]}: command not found`);
      return 127;
    }
    const p = Bun.spawn([bin, ...argv.slice(1)], { env, stdio: ["inherit", "inherit", "inherit"] });
    const code = await p.exited;
    const signal = p.signalCode;
    return signal ? 128 + (typeof signal === "number" ? signal : constants.signals[signal]) : code;
  } finally {
    process.off("SIGINT", ignore);
    process.off("SIGQUIT", ignore);
  }
}

/** Says why what changes things won't run in the worktree, and what to run instead. */
function refuse(what: string, wt: string) {
  console.error(`${what} would act on master, not this worktree (${wt}).`);
  console.error(`Apply only what you're testing: loadout --repo "${wt}" chezmoi apply <target>...`);
  return 1;
}

/** loadout chezmoi args, with the worktree as its repo when inside one (chzdi, chzapnv). */
export function read(args: string[]) {
  const wt = featureWorktree();
  return run(wt ? ["loadout", "--repo", wt, "chezmoi", ...args] : ["loadout", "chezmoi", ...args]);
}

/** loadout chezmoi args, or a refusal inside a feature worktree (chzap, chzad). */
export function write(args: string[]) {
  const wt = featureWorktree();
  return wt ? Promise.resolve(refuse(`chezmoi ${args[0]}`, wt)) : run(["loadout", "chezmoi", ...args]);
}

/**
 * The main checkout pulled (fast-forward only), then applied (chzup):
 * chezmoi's own update would apply a build that predates the pull.
 */
export async function update(args: string[]) {
  const wt = featureWorktree();
  if (wt) return refuse("chzup", wt);
  const src = mainCheckout();
  if (!src) {
    console.error("chzup: can't find the chezmoi source");
    return 1;
  }
  const pulled = await run(["git", "-C", src, "pull", "--ff-only"]);
  return pulled === 0 ? run(["loadout", "chezmoi", "apply", ...args]) : pulled;
}

/**
 * chztry <program> [args...]: renders the worktree into a preview home (all
 * of it, but no scripts or externals: nothing runs, nothing downloads) and
 * runs the program with its configs from there: ~/.config through
 * XDG_CONFIG_HOME, zsh through ZDOTDIR, starship through STARSHIP_CONFIG, the
 * worktree's ~/.local/bin first on PATH. Everything started from it (a shell
 * in nvim, panes in tmux) inherits that. tmux gets its own server, so the
 * preview config isn't read by the server you're in. Data, state and caches
 * stay the real ones (nvim's plugins aren't reinstalled). Each call
 * re-renders from scratch, so files removed in the worktree are gone too.
 */
export async function tryIn(args: string[]) {
  if (!args.length) {
    console.error("usage: chztry <program> [args...]  (inside a feature worktree)");
    return 2;
  }
  const wt = featureWorktree();
  if (!wt) {
    console.error("chztry: not in a feature worktree of the chezmoi source.");
    return 1;
  }
  // In memory where there's a runtime dir (tmpfs): chezmoi syncs every file
  // and state write to disk, which on btrfs turns 0.1s into 10s.
  const root = `${process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || "/tmp"}/chztry`;
  const preview = `${root}/${basename(wt)}`;
  rmSync(preview, { recursive: true, force: true });
  mkdirSync(preview, { recursive: true });
  // Any loadout command brings the worktree's build (.chezmoi-home/) up to date.
  const built = Bun.spawnSync(["loadout", "--repo", wt, "machine", "explain"], { env: process.env, stdin: "inherit", stdout: "ignore", stderr: "inherit" });
  if (!built.success) return built.exitCode || 1;
  const rendered = await run([
    "chezmoi", "--source", wt, "--destination", preview, "--persistent-state", `${preview}.boltdb`,
    "apply", "--force", "--exclude", "scripts,externals",
  ]);
  if (rendered !== 0) return rendered;
  const env: Record<string, string | undefined> = {
    ...process.env,
    XDG_CONFIG_HOME: `${preview}/.config`,
    ZDOTDIR: `${preview}/.config/zsh`,
    STARSHIP_CONFIG: `${preview}/.config/starship.toml`,
    PATH: `${preview}/.local/bin:${process.env.PATH}`,
  };
  if (args[0] === "tmux") {
    delete env.TMUX;
    return run(["tmux", "-L", `chztry-${basename(wt)}`, ...args.slice(1)], env);
  }
  return run(args, env);
}
