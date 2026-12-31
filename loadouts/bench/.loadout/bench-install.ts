// bench-install (../bench.loadout.ts): the bench CLI, built from its repo (a
// bare clone with its default branch's worktree, #bare-repo) and linked into
// ~/.local/bin. It builds on mise's bun: loadout's own can't `bun build
// --compile` (it fails writing the standalone module graph). New commits are
// an update to pick (outdated-bench.ts).
//
// Fetched over https, so a fresh machine clones it before GitHub knows its ssh
// key, and pushed over ssh.
import { existsSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { dirname } from "node:path";
import { $ } from "loadout/script";
import { addWorktree, cloneBare, defaultBranch, remotesOk, setRemotes } from "#bare-repo";

const HOME = process.env.HOME!;
const REMOTES = { url: "https://github.com/josemiguelo/bench.git", push: "git@github.com:josemiguelo/bench.git" };
const REPO = `${HOME}/Repos/gh/josemiguelo/bench`;
const LINK = `${HOME}/.local/bin/bench`;

/** The default branch's worktree, what's built; undefined when there's none. */
export async function checkout() {
  const branch = existsSync(REPO) ? await defaultBranch(REPO) : undefined;
  const dir = `${REPO}/all_worktrees/${branch}`;
  return branch && existsSync(dir) ? dir : undefined;
}

const binary = (dir: string) => `${dir}/build/bench`;

/**
 * bun in dir: mise's, `mise which bun` failing when it has none
 * (mise-tools-later installs it). Its folder leads PATH: the build script runs
 * `bun` again, and loadout's wrapper, ahead on PATH, would compile it.
 */
const bun = async (dir: string, ...args: string[]) => {
  const exe = (await $`mise which bun`.text()).trim();
  return $`${exe} ${args}`.cwd(dir).env({ ...process.env, PATH: `${dirname(exe)}:${process.env.PATH}` });
};

const linked = (target: string) =>
  lstatSync(LINK, { throwIfNoEntry: false })?.isSymbolicLink() === true && readlinkSync(LINK) === target;

export async function check() {
  const dir = await checkout();
  return dir !== undefined && (await remotesOk(REPO, REMOTES)) && existsSync(binary(dir)) && linked(binary(dir));
}

export async function install() {
  if (!existsSync(REPO)) {
    console.warn(`bench-install: cloning ${REMOTES.url}`);
    mkdirSync(dirname(REPO), { recursive: true });
    await cloneBare(REPO, REMOTES, "bench-install");
  } else if (!(await remotesOk(REPO, REMOTES))) {
    await setRemotes(REPO, REMOTES);
    console.warn("bench-install: origin fetches over https, pushes over ssh");
  }
  const dir = (await checkout()) ?? (await addWorktree(REPO, "bench-install"));

  await bun(dir, "install");
  await bun(dir, "run", "build");
  const target = binary(dir);
  if (!existsSync(target)) throw new Error(`the build left no ${target}`);
  if (linked(target)) return;
  mkdirSync(dirname(LINK), { recursive: true });
  // Also a dangling link; a folder there makes it fail.
  rmSync(LINK, { force: true });
  symlinkSync(target, LINK);
}
