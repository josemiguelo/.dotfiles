// gclone [git clone options] <url> [<dir>]: git clone, plus a home for the
// repo. Every argument goes to git clone as given, in any order; gclone only
// reads them the way git does (#gclone), to find the URL and the flags it
// adds to.
//
// Without a <dir>, the repo lands in ~/Repos/<host>/<owner>/<repo>, from
// nothing but its URL (https or ssh), and the shell cds into it.
//
//   git@github.com:ai-hero-dev/ai-coding-crash-course.git
//     -> ~/Repos/gh/ai-hero-dev/ai-coding-crash-course
//
// Hosts get a short name (github.com gh, gitlab.com gl, bitbucket.org bb,
// codeberg.org cb, git.sr.ht srht); any other host keeps its own name, with a
// warning. Only the last two path segments are kept, so a GitLab subgroup
// (gitlab.com/group/sub/repo) lands in gl/sub/repo, and a URL copied from the
// browser (…/owner/repo/tree/main/src) still finds owner/repo. A <dir> is
// honoured as git honours it, and everything below applies to it instead.
//
// --bare also adds a worktree for the default branch under
// all_worktrees/<branch> (the layout workmux expects, #bare-repo's
// addWorktree), cd'ing into the worktree rather than the bare root, and sets
// the fetch refspec (remote.<name>.fetch), which `git clone --bare` leaves
// unconfigured so that a later `git fetch` silently fetches nothing; with
// --single-branch (or --depth, which implies it) the refspec covers only that
// branch. Without --bare, gum asks whether to clone bare, and yes means
// --bare. --mirror is passed through with none of that: no question, no
// refspec (a mirror has its own), no worktree (its fetches would overwrite
// the checked-out branch).
//
// An existing folder is never touched: a clone of the same repo (compared by
// host/owner/repo, whatever the URL form; bare repos too) offers to cd there,
// a different repo or a non-repo folder is an error. A failed clone leaves
// nothing behind. Everything is printed through gum, on stderr and the
// terminal.
//
// A program can't cd its shell, so the folder to cd into is all it prints
// on stdout, nothing when there's none; the gclone function
// (zsh/plugins/repos) cds there.
import { mkdirSync, readdirSync, rmdirSync, statSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { $ } from "bun";
import { addWorktree, defaultBranch } from "#bare-repo";
import { gum, confirm } from "#gum";
import { HOSTS, identity, parse, readArgs } from "#gclone";
import { cwd } from "#tmux/session";

const HOME = process.env.HOME ?? "";

/** path with $HOME shown as ~. */
const tilde = (path: string) => (HOME && path.startsWith(HOME) ? `~${path.slice(HOME.length)}` : path);

/** git -C dir args: its output, trimmed, or undefined when it fails. */
async function git(dir: string, ...args: string[]) {
  const r = await $`git -C ${dir} ${args}`.quiet().nothrow();
  return r.exitCode === 0 ? r.stdout.toString().trim() : undefined;
}

// Every gum call below ends its own flags with --: gum would take a URL or
// path starting with -- for one of its flags and print its help instead.
const log = (level: "info" | "warn" | "error", ...args: string[]) => gum(["log", "--level", level, "--", ...args]);

/** gum's output for the terminal, on stderr: stdout is the shell's, for the folder. */
async function toStderr(args: string[], env?: Record<string, string | undefined>) {
  const { code, out } = await gum(args, { capture: true, env });
  if (out) process.stderr.write(`${out}\n`);
  return code;
}

/** The folder to cd into, the one thing on stdout, and done. */
function cdInto(dir: string): never {
  console.log(dir);
  process.exit(0);
}

async function help() {
  const color = process.stderr.isTTY && !process.env.NO_COLOR;
  const bold = (s: string) => (color ? `\x1b[1m${s}\x1b[0m` : s);
  await toStderr([
    "style", "--border", "rounded", "--padding", "0 1", "--",
    bold("gclone [git clone options] <url> [<dir>]"),
    "",
    "git clone, landing in ~/Repos/<host>/<owner>/<repo> and cd'ing there.",
    "  gclone git@github.com:owner/repo.git  ->  ~/Repos/gh/owner/repo",
    "Every option goes to git clone, in any order (git clone -h lists",
    "them); a <dir> is honoured as git honours it.",
    "",
    bold("URLs"),
    "  https, ssh:// and git@host:owner/repo, cloned exactly as given.",
    "  Browser URLs work too: …/owner/repo/tree/main/src, …/-/blob/…",
    "  Only the last two path segments are kept (GitLab group/sub/repo",
    "  lands in gl/sub/repo).",
    "  Host folders: github.com gh, gitlab.com gl, bitbucket.org bb,",
    "  codeberg.org cb, git.sr.ht srht.",
    "  Any other host keeps its own name, with a warning.",
    "",
    bold("What it adds to git clone"),
    "  --bare      Also adds a worktree for the default branch under",
    "              all_worktrees/<branch> (workmux's layout), cds into",
    "              it, and sets the fetch refspec bare clones lack.",
    "  no --bare   gum asks whether to clone bare; yes means --bare.",
    "  --mirror    Nothing: no question, no worktree, no refspec.",
    "  -h, --help  Show this help.",
    "",
    bold("Already there"),
    "  The same repo (any URL form, bare too): offers to cd into it, or",
    "  into one of its worktrees. Another repo, or a folder with files",
    "  that isn't a repo: an error, and it's left alone.",
    "",
    bold("Failures"),
    "  git never stops to ask for a password or a host key: the clone",
    "  fails and prints git's error, leaving no folders behind.",
  ], color ? { ...process.env, CLICOLOR_FORCE: "1" } : undefined);
}

/** A bare repo's worktrees, without the bare entry `worktree list` always lists first (a "bare" line, no HEAD or branch). */
async function worktreesOf(dir: string) {
  const worktrees: string[] = [];
  let wt = "";
  let isBare = false;
  for (const line of ((await git(dir, "worktree", "list", "--porcelain")) ?? "").split("\n")) {
    if (line.startsWith("worktree ")) {
      if (wt && !isBare) worktrees.push(wt);
      wt = line.slice("worktree ".length);
      isBare = false;
    } else if (line === "bare") {
      isBare = true;
    }
  }
  if (wt && !isBare) worktrees.push(wt);
  return worktrees;
}

/** Already cloned there: offers to cd into it, or into one of its worktrees when it's bare. */
async function alreadyCloned(target: string): Promise<never> {
  await log("info", "Already cloned:", "path", tilde(target));
  if ((await git(target, "rev-parse", "--is-bare-repository")) === "true") {
    // A bare repo has no files of its own to cd into; offer its worktrees instead.
    const worktrees = await worktreesOf(target);
    if (worktrees.length === 1) {
      if (await confirm(`cd into ${tilde(worktrees[0])}?`)) cdInto(worktrees[0]);
    } else if (worktrees.length > 1) {
      const { out } = await gum(["choose", "--header", "cd into which worktree?"], {
        capture: true,
        input: `${worktrees.map(tilde).join("\n")}\n`,
      });
      if (out) cdInto(out.replace(/^~/, HOME));
    } else if (await confirm(`cd into ${tilde(target)}?`)) {
      cdInto(target);
    }
    process.exit(0);
  }
  if (await confirm(`cd into ${tilde(target)}?`)) cdInto(target);
  process.exit(0);
}

/** A failed clone's empty parent folders removed, up to (and including) the first one this clone created. */
function cleanup(target: string, created: string) {
  if (!created) return;
  for (let dir = dirname(target); dir.startsWith(created) && existsSync(dir); dir = dirname(dir)) {
    try {
      rmdirSync(dir);
    } catch {
      return;
    }
  }
}

async function main(argv: string[]) {
  if (!Bun.which("gum")) {
    console.error("gclone: needs gum (https://github.com/charmbracelet/gum)");
    process.exit(1);
  }

  const args = readArgs(argv);
  if ("error" in args) {
    await log("error", ...args.error);
    process.exit(1);
  }
  let { bare } = args;
  const { positional, mirror, single } = args;

  if (argv.length === 0 || args.help) {
    await help();
    process.exit(argv.length === 0 ? 1 : 0);
  }

  const url = positional[0];
  const repo = url ? parse(url) : undefined;
  if (!repo) {
    await log("error", "Not a repository URL:", "url", url || "none");
    process.exit(1);
  }
  const { host, short, owner } = repo;
  let target: string;
  if (positional.length > 1) {
    // Against the folder as the shell names it ($PWD, links kept), as zsh's
    // :a did: the path printed is the one the shell cds to.
    target = resolve(cwd(), positional[1]);
  } else {
    target = `${HOME}/Repos/${short}/${owner}/${repo.repo}`;
    if (!HOSTS[host]) await log("warn", "Unknown host, using its name as the folder:", "host", host);
  }

  if (existsSync(target)) {
    if (await git(target, "rev-parse", "--git-dir")) {
      // The URLs as configured: `remote get-url` applies url.*.insteadOf
      // rewrites, which can turn one into something that no longer names the
      // repo. Any remote counts, since --origin may have named it otherwise.
      let existing = "";
      for (const r of ((await git(target, "remote")) ?? "").split("\n").filter(Boolean)) {
        existing = (await git(target, "config", "--get", `remote.${r}.url`)) ?? "";
        if (existing && identity(existing) === identity(url)) await alreadyCloned(target);
      }
      await log("error", "Another repo is already there:", "path", tilde(target), "origin", existing || "none");
      process.exit(1);
    }
    if (statSync(target).isDirectory() && readdirSync(target).length > 0) {
      await log("error", "Folder exists and isn't a git repo:", "path", tilde(target));
      process.exit(1);
    }
  }

  const cmd = ["git", "clone"];
  if (!bare && !mirror && (await confirm(`Clone ${owner}/${repo.repo} as a bare repo + worktree?`))) {
    bare = true;
    cmd.push("--bare");
  }
  cmd.push(...argv);
  if (positional.length <= 1) cmd.push(target);

  // The first folder this clone creates, so a failed clone can remove what it
  // made (only while empty: other repos may have landed there meanwhile).
  let created = target;
  while (!existsSync(dirname(created))) created = dirname(created);
  if (existsSync(created)) created = "";
  mkdirSync(dirname(target), { recursive: true });

  const kind = mirror ? " (mirror)" : bare ? " (bare)" : "";

  // The spinner hides the terminal, so git and ssh must not stop to ask for a
  // password or an unknown host key: they fail instead, and --show-error
  // prints git's own message.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: `${process.env.GIT_SSH_COMMAND || "ssh"} -o BatchMode=yes` };
  if ((await toStderr(["spin", "--show-error", "--title", `Cloning ${owner}/${repo.repo}${kind}…`, "--", ...cmd], env)) !== 0) {
    await log("error", "git clone failed:", "url", url);
    cleanup(target, created);
    process.exit(1);
  }

  if (mirror || !bare) {
    await log("info", `Cloned${kind}:`, "path", tilde(target));
    cdInto(target);
  }

  if (!(await defaultBranch(target))) {
    // --revision detaches HEAD and clones no branch: nothing to add a
    // worktree for, or to fetch.
    await log("warn", "No branch to add a worktree for, HEAD is detached:", "path", tilde(target));
    cdInto(target);
  }
  // The remote is origin unless --origin or clone.defaultRemoteName named it
  // otherwise; a fresh clone has only that one.
  const remote = ((await git(target, "remote")) ?? "").split("\n")[0];
  let worktree: string;
  try {
    worktree = await addWorktree(target, "gclone", { remote, single });
  } catch {
    await log("error", "Couldn't add the initial worktree:", "branch", (await defaultBranch(target)) ?? "");
    cdInto(target);
  }
  await log("info", "Cloned bare:", "path", tilde(target), "worktree", tilde(worktree));
  cdInto(worktree);
}

if (import.meta.main) await main(process.argv.slice(2));
