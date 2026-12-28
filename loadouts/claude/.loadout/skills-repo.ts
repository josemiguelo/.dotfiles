// Keeps ~/Repos/gh/josemiguelo/skills cloned (bare + worktree, #bare-repo) and
// symlinks each skill it contains into ~/.claude/skills/<name> and
// ~/.agents/skills/<name> -- individually, not as one directory-level symlink:
// tools like `workmux setup --skills` and `herdr-core-skill` write their own
// skills into those folders, and a blanket symlink would redirect that content
// into this tracked repo.
//
// The repo is public: it's fetched over https, so a fresh machine clones it
// before GitHub knows its ssh key, and pushed over ssh (remote.origin.pushurl).
// An existing checkout gets both urls set too.
//
import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync } from "node:fs";
import { $ } from "loadout/script";
import { cloneBare, defaultBranch, remotesOk, setRemotes } from "#bare-repo";

const HOME = process.env.HOME!;
const REMOTES = { url: "https://github.com/josemiguelo/skills.git", push: "git@github.com:josemiguelo/skills.git" };
const REPO = `${HOME}/Repos/gh/josemiguelo/skills`;
const SKILLS_DIRS = [`${HOME}/.claude/skills`, `${HOME}/.agents/skills`];

const isDir = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
const isLink = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/**
 * The default branch's worktree specifically -- not just whichever one `git
 * worktree list` happens to print first. A feature worktree can exist
 * alongside it (in-progress work, not yet merged back), and symlinks must
 * always converge on the default branch's content, never on whatever feature
 * worktree happens to exist at the time. "" when there's none.
 */
async function worktreePath() {
  const branch = await defaultBranch(REPO);
  if (!branch) return "";
  const list = await $`git -C ${REPO} worktree list --porcelain`.quiet().nothrow();
  let path = "";
  for (const line of list.stdout.toString().split("\n")) {
    if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
    else if (line === `branch refs/heads/${branch}`) return path;
  }
  return "";
}

/** Every top-level skill directory the worktree has. */
function skillNames(wt: string) {
  if (!isDir(wt)) return [];
  return readdirSync(wt, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== ".git")
    .map((entry) => entry.name);
}

/**
 * Links in SKILLS_DIR into the worktree whose skill is gone from it (removed
 * or renamed in the repo). Only links into this repo's worktree: Omarchy's
 * links and the folders other tools write are never ours.
 */
function staleLinks(dir: string, wt: string) {
  let names: string[];
  try {
    names = readdirSync(dir).filter((name) => !name.startsWith(".")).sort();
  } catch {
    return [];
  }
  return names
    .map((name) => `${dir}/${name}`)
    .filter((link) => isLink(link) && readlinkSync(link).startsWith(`${wt}/`) && !existsSync(link));
}

export async function check() {
  if (!isDir(REPO) || !(await remotesOk(REPO, REMOTES))) return false;
  const wt = await worktreePath();
  if (!wt || SKILLS_DIRS.some((dir) => staleLinks(dir, wt).length > 0)) return false;
  const names = skillNames(wt);
  return SKILLS_DIRS.every((dir) =>
    names.every((name) => {
      const link = `${dir}/${name}`;
      return isLink(link) && readlinkSync(link) === `${wt}/${name}`;
    }),
  );
}

export async function install() {
  if (!isDir(REPO)) {
    console.log(`skills-repo: cloning ${REMOTES.url}`);
    await cloneBare(REPO, REMOTES, "skills-repo");
  } else if (!(await remotesOk(REPO, REMOTES))) {
    await setRemotes(REPO, REMOTES);
    console.log("skills-repo: origin fetches over https, pushes over ssh");
  }

  const wt = await worktreePath();
  if (!wt) throw new Error(`skills-repo: ${REPO} has no worktree -- clone it manually first`);

  for (const dir of SKILLS_DIRS) {
    mkdirSync(dir, { recursive: true });
    for (const link of staleLinks(dir, wt)) {
      rmSync(link);
      console.log(`skills-repo: unlinked ${link} (gone from the repo)`);
    }
    for (const name of skillNames(wt)) {
      const link = `${dir}/${name}`;
      const target = `${wt}/${name}`;
      if (isLink(link)) {
        if (readlinkSync(link) !== target) {
          rmSync(link);
          symlinkSync(target, link);
          console.log(`skills-repo: relinked ${link}`);
        }
      } else if (existsSync(link)) {
        console.warn(`skills-repo: ${link} exists and isn't a symlink; leaving it`);
      } else {
        symlinkSync(target, link);
        console.log(`skills-repo: linked ${link}`);
      }
    }
  }
}
