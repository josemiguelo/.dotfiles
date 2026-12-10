// Bare clones with their default branch checked out in all_worktrees/<branch>,
// the layout `gclone --bare` (loadouts/repos/.loadout/bin/gclone.ts) makes,
// for bare-repos and skills-repo: fetched from one url (https for a public
// repo, so a fresh machine clones it before GitHub knows its ssh key) and
// pushed to another (ssh, remote.origin.pushurl). gclone adds the worktree
// to a clone of its own (addWorktree).
import { $ } from "loadout/script";

/** Where a clone fetches from and pushes to. */
export type Remotes = { url: string; push: string };

/** Its output, trimmed, or undefined when it fails. */
async function git(dir: string, ...args: string[]) {
  const result = await $`git -C ${dir} ${args}`.quiet().nothrow();
  return result.exitCode === 0 ? result.stdout.toString().trim() : undefined;
}

/** The branch the bare repo's HEAD names: its default branch. */
export const defaultBranch = (dir: string) => git(dir, "symbolic-ref", "--quiet", "--short", "HEAD");

/** origin fetches from url and pushes to push. */
export const remotesOk = async (dir: string, { url, push }: Remotes) =>
  (await git(dir, "config", "--get", "remote.origin.url")) === url &&
  (await git(dir, "config", "--get", "remote.origin.pushurl")) === push;

export async function setRemotes(dir: string, { url, push }: Remotes) {
  await $`git -C ${dir} config remote.origin.url ${url}`.quiet();
  await $`git -C ${dir} config remote.origin.pushurl ${push}`.quiet();
}

/**
 * A bare clone of remotes.url in dir and its default branch's worktree,
 * tracking origin. `git clone --bare` leaves remote.origin.fetch unset, unlike
 * a plain clone, so a later fetch would silently fetch nothing; it's set here
 * (addWorktree). who names the script in its error.
 */
export async function cloneBare(dir: string, remotes: Remotes, who: string) {
  await $`git clone --quiet --bare -- ${remotes.url} ${dir}`.quiet();
  await setRemotes(dir, remotes);
  await addWorktree(dir, who);
}

/** What addWorktree sets up besides the defaults: gclone's clone options. */
export type WorktreeOptions = {
  /** The remote the clone fetches from: origin unless --origin or clone.defaultRemoteName named it otherwise. */
  remote?: string;
  /** Only the default branch was cloned (--single-branch, or --depth, which implies it). */
  single?: boolean;
};

/**
 * The default branch's worktree in dir's all_worktrees/<branch>, tracking the
 * remote: the rest of cloneBare, and what repairs a clone it left halfway (a
 * fetch or `worktree add` that failed after the clone). Returns its path.
 */
export async function addWorktree(dir: string, who: string, { remote = "origin", single = false }: WorktreeOptions = {}) {
  const branch = await defaultBranch(dir);
  if (!branch) throw new Error(`${who}: no default branch in ${dir}`);
  // `git clone --bare` mirrors refs/heads/* from the remote into the bare
  // repo's own refs/heads/* once, but, unlike a plain clone, leaves
  // remote.<name>.fetch unset, so a later `git fetch` has no refspec and
  // silently fetches nothing. A single-branch clone gets what a plain one
  // would: that branch only.
  const refspec = single ? `+refs/heads/${branch}:refs/remotes/${remote}/${branch}` : `+refs/heads/*:refs/remotes/${remote}/*`;
  await $`git -C ${dir} config ${`remote.${remote}.fetch`} ${refspec}`.quiet();
  await $`git -C ${dir} fetch --quiet --prune ${remote}`.quiet().nothrow();
  const worktree = `${dir}/all_worktrees/${branch}`;
  // A worktree recorded but gone from disk would refuse the add.
  await $`git -C ${dir} worktree prune`.quiet().nothrow();
  await $`git -C ${dir} worktree add --quiet ${worktree} ${branch}`.quiet();
  // Not set by `worktree add` on its own: the branch exists locally from the
  // bare clone itself, not from a fetch that would have wired tracking up.
  await $`git -C ${worktree} branch --quiet --set-upstream-to=${`${remote}/${branch}`} ${branch}`.quiet().nothrow();
  return worktree;
}
