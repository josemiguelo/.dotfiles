// Lists what a feature worktree of the dotfiles would leave behind on this
// machine: targets its configs manage but the main checkout's don't ($HOME's
// and the / ones alike), that exist on disk. Once the worktree is gone
// nothing manages them, and `chezmoi verify` from the main checkout never
// mentions them. Exits 1 when there are any, so as workmux's pre_remove hook
// (.workmux.yaml) it stops `workmux remove` until they're dealt with;
// DOTFILES_CHECK_SKIP=1 lets it through. It also says when managed targets
// differ from the main checkout's state (an abandoned feature's edits), which
// `loadout config apply` from the main checkout restores. It asks chezmoi
// through `loadout --repo <checkout> chezmoi`, which brings each checkout's
// build (.chezmoi-home/, .chezmoi-root/) up to date first. Deletes nothing.
// Usage: dotfiles-worktree-check [worktree] [main-checkout]; the hook gets the
// worktree from WM_WORKTREE_PATH. The main checkout is chezmoi's source (its
// top, #chz), never WM_PROJECT_ROOT: in the bare-clone layout that's the bare
// repo, which has no checkout (2026-12-09: every cleanup failed on it).
import { lstatSync, realpathSync } from "node:fs";
import { mainCheckout } from "#chz";

const who = "dotfiles-worktree-check";

function fail(message: string, code = 1): never {
  console.error(`${who}: ${message}`);
  process.exit(code);
}

/** loadout --repo checkout chezmoi args: its output; a failure ends the check. */
function chezmoi(checkout: string, ...args: string[]) {
  const p = Bun.spawnSync(["loadout", "--repo", checkout, "chezmoi", ...args], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  if (!p.success) fail(`loadout --repo ${checkout} chezmoi ${args.join(" ")} failed (exit ${p.exitCode})`);
  return p.stdout.toString();
}

const exists = (path: string) => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

const toplevel = () => {
  const p = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { env: process.env, stdin: "ignore", stderr: "inherit" });
  return p.success ? p.stdout.toString().trim() : fail("not in a git checkout; give the worktree");
};

/** path with its links resolved; one that isn't there ends the check. */
const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return fail(`${path}: no such folder`, 2);
  }
};

function main([wtArg, mainArg]: string[]) {
  const wt = real(wtArg || process.env.WM_WORKTREE_PATH || toplevel());
  const main = real(mainArg || mainCheckout() || fail("can't find chezmoi's source checkout; give it"));
  if (wt === main) fail(`${wt} is the main source; give a feature worktree`, 2);

  const managed = (checkout: string) => chezmoi(checkout, "managed", "--path-style", "absolute").split("\n").filter(Boolean);
  const byMain = new Set(managed(main));
  const left = managed(wt).filter((p) => !byMain.has(p) && exists(p)).sort();

  let rc = 0;
  if (left.length) {
    console.log(`Only ${wt} manages these, and they exist; they'd be left on this machine:`);
    for (const p of left) console.log(`  ${p}`);
    console.log("Delete the ones you don't want, then remove the worktree again");
    console.log("(DOTFILES_CHECK_SKIP=1 workmux remove keeps them).");
    rc = 1;
  }

  const verify = Bun.spawnSync(["loadout", "--repo", main, "chezmoi", "verify"], { env: process.env, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  if (!verify.success) {
    console.log(`These differ from ${main}'s state; loadout config apply restores them:`);
    for (const line of chezmoi(main, "status").split("\n").filter(Boolean)) console.log(`  ${line}`);
  }

  if (rc !== 0 && process.env.DOTFILES_CHECK_SKIP === "1") {
    console.log("DOTFILES_CHECK_SKIP=1: going ahead and leaving them.");
    rc = 0;
  }
  return rc;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
