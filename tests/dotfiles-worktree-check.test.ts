// Tests dotfiles-worktree-check (loadouts/chezmoi/.loadout/bin) against a
// throwaway fixture: a fake $HOME, a tiny git repo as the main chezmoi source
// and a linked worktree of it, all inside one mkdtemp dir. HOME and the XDG
// dirs point there, so the real chezmoi binary only ever sees fixture
// config, state and files; the real home and dotfiles are never touched.
// The script asks chezmoi through `loadout --repo <checkout> chezmoi`; the
// fixture is a plain chezmoi source, so a fake loadout on PATH hands that to
// the real chezmoi as --source <checkout>.
// Run: loadout bun test tests/dotfiles-worktree-check.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command, REPO } from "./command-fixture.ts";

// Real paths (macOS's /tmp and /var are symlinks into /private), so $HOME
// matches what chezmoi and the script (realpath) use.
const WORK = realpathSync(mkdtempSync(join(tmpdir(), "dotfiles-worktree-check-test-")));
const H = `${WORK}/home`;
const SRC = `${WORK}/src`;
const WT = `${WORK}/wt`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

const { BUN_BE_BUN: _, LOADOUT_BUN: __, ...outer } = process.env;
const ENV = {
  ...outer,
  HOME: H,
  XDG_CONFIG_HOME: `${H}/.config`,
  XDG_CACHE_HOME: `${H}/.cache`,
  XDG_DATA_HOME: `${H}/.local/share`,
  GIT_CONFIG_GLOBAL: `${WORK}/gitconfig`,
  GIT_CONFIG_NOSYSTEM: "1",
  PATH: `${WORK}/bin:${process.env.PATH}`,
};

mkdirSync(`${H}/.config/chezmoi`, { recursive: true });
mkdirSync(SRC, { recursive: true });
mkdirSync(`${WORK}/bin`, { recursive: true });
writeFileSync(`${WORK}/gitconfig`, "");
writeFileSync(`${H}/.config/chezmoi/chezmoi.toml`, `sourceDir = "${SRC}"\n`);
writeFileSync(
  `${WORK}/bin/loadout`,
  [
    "#!/usr/bin/env bash",
    '[[ $1 == --repo && $3 == chezmoi ]] || { echo "fake loadout: unexpected $*" >&2; exit 99; }',
    'src=$2; shift 3; exec chezmoi --source "$src" "$@"',
  ].join("\n"),
);
chmodSync(`${WORK}/bin/loadout`, 0o755);

/** argv's exit code and output; a failure throws, unless mayFail (the script's own). */
function sh(argv: string[], { cwd = WORK, env = {} as Record<string, string>, mayFail = false } = {}) {
  const p = Bun.spawnSync(argv, { cwd, env: { ...ENV, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  if (!mayFail && !p.success) throw new Error(`${argv.join(" ")}: ${p.stderr}`);
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}
const g = (...args: string[]) => sh(["git", "-c", "user.name=test", "-c", "user.email=test@example.com", ...args]);
const check = (args: string[], opts: { cwd?: string; env?: Record<string, string> } = {}) =>
  sh(command("chezmoi", "dotfiles-worktree-check", ...args), { ...opts, mayFail: true });

g("-C", SRC, "init", "-q", "-b", "master");
writeFileSync(`${SRC}/dot_a`, "a\n");
g("-C", SRC, "add", "-A");
g("-C", SRC, "commit", "-qm", "init");
g("-C", SRC, "worktree", "add", "-q", "-b", "feat", WT);
sh(["chezmoi", "apply"]);

describe("dotfiles-worktree-check", () => {
  test("worktree that adds nothing: exits 0, lists nothing", () => {
    const r = check([WT, SRC]);
    expect(r.code).toBe(0);
    expect(r.out).not.toContain("left on");
  });

  test("worktree with a new file applied to $HOME, another not applied", () => {
    writeFileSync(`${WT}/dot_new`, "new\n");
    writeFileSync(`${WT}/dot_unapplied`, "never\n");
    sh(["chezmoi", "--source", WT, "apply", `${H}/.new`]);
    const r = check([WT, SRC]);
    expect(r.code).toBe(1); // which stops bench wt remove
    expect(r.out).toContain(`${H}/.new`); // lists the applied file
    expect(r.out).not.toContain(`${H}/.unapplied`); // skips a target that doesn't exist on disk
    expect(r.out).not.toContain(`${H}/.a`); // skips a target the main source manages too
  });

  test("DOTFILES_CHECK_SKIP=1: exits 0, still lists the file, says it's leaving them", () => {
    const r = check([WT, SRC], { env: { DOTFILES_CHECK_SKIP: "1" } });
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${H}/.new`);
    expect(r.out).toContain("going ahead");
  });

  test("worktree that changed a managed file: says it differs, naming it", () => {
    writeFileSync(`${WT}/dot_a`, "changed\n");
    sh(["chezmoi", "--source", WT, "apply", `${H}/.a`]);
    const r = check([WT, SRC]);
    // chezmoi status's line for it: modified, by its path under $HOME.
    expect(r.out).toContain(`These differ from ${SRC}'s state; loadout config apply restores them:\n   M .a\n`);
  });

  test("a folder that isn't there: exits 2, one line saying so, no stack trace", () => {
    const r = check([`${WT}-gone`, SRC]);
    expect(r.code).toBe(2);
    expect(r.out).toBe(`dotfiles-worktree-check: ${WT}-gone: no such folder\n`);
  });

  test("the main source given as the worktree: exits 2, says why", () => {
    const r = check([SRC, SRC]);
    expect(r.code).toBe(2);
    expect(r.out).toContain("is the main source");
  });

  test("no arguments: the current checkout, against the main one", () => {
    const main = check([], { cwd: SRC });
    expect(main.code).toBe(2);
    expect(main.out).toContain("is the main source");
    expect(check([], { cwd: WT }).out).toContain(`differ from ${SRC}`);
  });

  test("as bench's hook (.bench.toml): the worktree it names, whatever the folder it runs in", () => {
    const { hooks } = Bun.TOML.parse(readFileSync(`${REPO}/.bench.toml`, "utf8")) as { hooks: { pre_remove: { argv: string[] }[] } };
    const [name, ...args] = hooks.pre_remove[0]!.argv.map((word) => word.replace("{{worktree}}", WT));
    expect(name).toBe("dotfiles-worktree-check");
    expect(args).toEqual([WT]);
    for (const cwd of [WT, WORK]) {
      const r = check(args, { cwd });
      expect(r.code).toBe(1);
      expect(r.out).toContain(`${H}/.new`);
      expect(r.out).toContain("DOTFILES_CHECK_SKIP=1 bench wt remove keeps them");
    }
  });

  test("no arguments, with chezmoi's source in a .chezmoiroot folder (as the dotfiles' .chezmoi-home)", () => {
    mkdirSync(`${SRC}/home`);
    g("-C", SRC, "mv", "dot_a", "home/dot_a");
    writeFileSync(`${SRC}/.chezmoiroot`, "home\n");
    expect(check([], { cwd: SRC }).code).toBe(2);
  });
});
