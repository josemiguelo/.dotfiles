// herdr-omarchy-layout (../herdr.loadout.ts): Herdr's `omarchy` layout and its
// mods, from the herdr-omarchy repo (a bare clone with its default branch's
// worktree, #bare-repo). The repo's own installer, scripts/install.mjs, says
// what's missing and copies it; it runs on loadout's bun, so a machine needs no
// node. The layout is shown on the first install only: one picked later stays.
// New commits are an update to pick (outdated-herdr-omarchy-layout.ts).
//
// The repo is public: fetched over https, so a fresh machine clones it before
// GitHub knows its ssh key, and pushed over ssh.
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { $, succeeds } from "loadout/script";
import { addWorktree, cloneBare, defaultBranch, remotesOk, setRemotes } from "#bare-repo";

const HOME = process.env.HOME!;
const REMOTES = { url: "https://github.com/josemiguelo/herdr-omarchy.git", push: "git@github.com:josemiguelo/herdr-omarchy.git" };
const REPO = `${HOME}/Repos/gh/josemiguelo/herdr-omarchy`;
const LAYOUT = `${process.env.HERDR_APP_HOME || `${HOME}/.config/herdr-app`}/layouts/omarchy.json`;

/** The default branch's worktree, what's installed; undefined when there's none. */
export async function checkout() {
  const branch = existsSync(REPO) ? await defaultBranch(REPO) : undefined;
  const dir = `${REPO}/all_worktrees/${branch}`;
  return branch && existsSync(dir) ? dir : undefined;
}

/** The repo's installer, on the bun this runs in: loadout's own, which BUN_BE_BUN makes run a file. */
const installer = (dir: string, ...args: string[]) =>
  $`${process.execPath} ${dir}/scripts/install.mjs ${args}`.env({ ...process.env, BUN_BE_BUN: "1" });

export async function check() {
  const dir = await checkout();
  if (!dir || !(await remotesOk(REPO, REMOTES))) return false;
  const { exitCode, stdout, stderr } = await installer(dir, "--check").quiet().nothrow();
  if (exitCode !== 0) console.warn(`herdr-omarchy-layout: ${(stderr.toString() || stdout.toString()).trim()}`);
  return exitCode === 0;
}

export async function install() {
  if (!existsSync(REPO)) {
    console.log(`herdr-omarchy-layout: cloning ${REMOTES.url}`);
    mkdirSync(dirname(REPO), { recursive: true });
    await cloneBare(REPO, REMOTES, "herdr-omarchy-layout");
  } else if (!(await remotesOk(REPO, REMOTES))) {
    await setRemotes(REPO, REMOTES);
    console.log("herdr-omarchy-layout: origin fetches over https, pushes over ssh");
  }
  const dir = (await checkout()) ?? (await addWorktree(REPO, "herdr-omarchy-layout"));

  const first = !existsSync(LAYOUT);
  // Before anything is copied: once the layout is there, it's no longer the first install.
  if (first && !(await succeeds($`herdr-app status`))) throw new Error("Herdr isn't open: open it, then run this again (it shows the layout)");
  await installer(dir);
  if (first) await $`herdr-app do layout.switch --name omarchy`;
}
