#!/usr/bin/env bun
// One-off, once per machine: moves the dotfiles' checkout from
// ~/.local/share/chezmoi (a plain clone, its features in
// ~/.local/share/chezmoi__worktrees) to a bare clone in
// ~/Repos/gh/josemiguelo/dotfiles with master checked out in
// all_worktrees/master (#bare-repo's layout, the other repos'). Run it from
// the old checkout once it has pulled the commit that made the move:
//
//   git -C ~/.local/share/chezmoi pull --ff-only
//   loadout bun ~/.local/share/chezmoi/loadouts/chezmoi/.loadout/move-checkout.ts
//
// It refuses while the old checkout has feature worktrees, commits origin
// lacks, or changes outside machines/state/ (loadout's, which it carries
// over). The new clone is origin's master, from GitHub; then the old folders
// are deleted and it says what to run next. Delete this file once every
// machine has moved.
import { cpSync, existsSync, readdirSync, rmdirSync, rmSync } from "node:fs";
import { $, fail } from "loadout/script";
import { cloneBare } from "#bare-repo";

const HOME = process.env.HOME || fail("HOME isn't set");
const OLD = `${HOME}/.local/share/chezmoi`;
const OLD_WORKTREES = `${OLD}__worktrees`;
const DIR = `${HOME}/Repos/gh/josemiguelo/dotfiles`;
const MAIN = `${DIR}/all_worktrees/master`;
// As dotfilesHttps and dotfilesSsh (chezmoi.loadout.ts): pulls over https, pushes over ssh.
const remotes = { url: "https://github.com/josemiguelo/.dotfiles.git", push: "git@github.com:josemiguelo/.dotfiles.git" };
// A child repo's machine names its checkout here (bootstrap.sh --child).
const CHILD_FILE = `${HOME}/.config/loadout/repo`;

const lines = (text: string) => text.split("\n").filter(Boolean);

if (existsSync(DIR)) fail(`${DIR} exists already: this machine has moved, or something else is there`);
if (!existsSync(`${OLD}/.git`)) fail(`no plain clone at ${OLD}`);

// Its feature worktrees would lose their repo.
const others = lines(await $`git -C ${OLD} worktree list --porcelain`.text())
  .filter((l) => l.startsWith("worktree "))
  .map((l) => l.slice("worktree ".length))
  .filter((p) => p !== OLD);
if (others.length > 0) {
  fail(`${OLD} has feature worktrees: finish or remove them first (workmux merge / workmux remove):\n  ${others.join("\n  ")}`);
}

// Commits origin lacks would be lost; the new clone has what origin has.
await $`git -C ${OLD} fetch --quiet origin`;
const ahead = Number.parseInt(await $`git -C ${OLD} rev-list --count ${"@{u}..HEAD"}`.text(), 10);
if (ahead > 0) fail(`${OLD} has ${ahead} commit(s) origin lacks: push them first`);

// Uncommitted changes: loadout's state files are carried over, anything else refuses.
const changed = lines(await $`git -C ${OLD} status --porcelain --untracked-files=all`.text()).map((l) => l.slice(3));
const state = changed.filter((p) => /^machines\/state\/[^/]+\.json$/.test(p));
const rest = changed.filter((p) => !state.includes(p));
if (rest.length > 0) fail(`${OLD} has uncommitted changes: commit and push them, or drop them:\n  ${rest.join("\n  ")}`);

console.log(`cloning ${remotes.url} into ${DIR}`);
await cloneBare(DIR, remotes, "move-checkout");
if (!existsSync(MAIN)) fail(`${DIR}'s default branch isn't master: everything expects master's worktree at ${MAIN}`);
// The repo's hooks (.githooks/pre-commit refuses a commit whose lock is stale).
await $`git -C ${DIR} config core.hooksPath .githooks`.quiet();
for (const p of state) {
  if (!existsSync(`${OLD}/${p}`)) continue;
  cpSync(`${OLD}/${p}`, `${MAIN}/${p}`);
  console.log(`carried over ${p}`);
}
// The editor's and the pre-commit hook's types.
await $`loadout bun install --frozen-lockfile`.cwd(MAIN).quiet();

rmSync(OLD, { recursive: true, force: true });
if (existsSync(OLD_WORKTREES) && readdirSync(OLD_WORKTREES).length === 0) rmdirSync(OLD_WORKTREES);
console.log(`deleted ${OLD}`);

const child = existsSync(CHILD_FILE) ? (await Bun.file(CHILD_FILE).text()).trim() : "";
console.log(`
The dotfiles are at ${MAIN}. Next, in this order:`);
if (child !== "") {
  console.log(`  git -C ${child} pull --ff-only   # the child names its parent's new path
  loadout config apply`);
} else {
  console.log(`  loadout --repo ${MAIN} config apply`);
}
console.log(`  exec zsh                 # LOADOUT_REPO and the rest, as applied
  loadout script run --all # what wrote the old checkout's path into a hook writes the new one
Shells, editors and tmux sessions opened in ${OLD} are in a deleted folder now.`);
