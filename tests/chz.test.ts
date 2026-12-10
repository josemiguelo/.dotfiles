// Tests the chezmoi shortcuts (chzdi, chzapnv, chzap, chzad, chzup, chztry in
// loadouts/chezmoi/.loadout/bin, #chz) in isolation: a fake `chezmoi` on PATH
// logs its arguments (and answers `source-path` with the fixture source), a
// fake `loadout` logs its own ("loadout …") to the same log, and the fixture
// holds a tiny git repo as the source, a linked worktree of it and an
// unrelated repo, all inside one mkdtemp dir. Never touches the real
// dotfiles, chezmoi or $HOME. chztry's program is a fake `tmux` (logs its
// args and $TMUX) or `sh`; the fake chezmoi's apply into a --destination
// renders a command's shim naming the main source's copy, as a build does,
// and a file that isn't a shim.
// Run: loadout bun test tests/chz.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command, LOADOUT } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "chz-test-")));
const H = `${WORK}/home`;
const SRC = `${WORK}/src`;
const WT = `${WORK}/wt`;
const OTHER = `${WORK}/other`;
const FAKEBIN = `${WORK}/fakebin`;
const LOG = `${WORK}/chezmoi-calls.log`;
const GITCONFIG = `${WORK}/gitconfig`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

for (const d of [H, SRC, OTHER, FAKEBIN]) mkdirSync(d, { recursive: true });
const fake = (name: string, body: string) => {
  writeFileSync(`${FAKEBIN}/${name}`, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(`${FAKEBIN}/${name}`, 0o755);
};
// The fake chezmoi: `source-path` prints the fixture source; anything else is
// logged, one call per line.
fake(
  "chezmoi",
  `if [[ "$1" == source-path ]]; then echo "$FAKE_SOURCE"; exit 0; fi
echo "$*" >> "$CHEZMOI_LOG"
dest=
while (( $# )); do [[ "$1" == --destination ]] && dest=$2; shift; done
[[ -n "$dest" ]] || exit 0
mkdir -p "$dest/.local/bin"
printf '%s\\n' '#!/bin/sh' '# Written by loadout for the command demo; do not edit.' "exec '${LOADOUT}' bun '${SRC}/loadouts/demo/.loadout/bin/demo.ts' \\"\\$@\\"" > "$dest/.local/bin/demo"
printf '%s\\n' '#!/bin/sh' "exec '${LOADOUT}' bun '/elsewhere/demo.ts' \\"\\$@\\"" > "$dest/.local/bin/plain"
chmod +x "$dest/.local/bin/demo" "$dest/.local/bin/plain"`,
);
fake("loadout", 'echo "loadout $*" >> "$CHEZMOI_LOG"');
fake("tmux", 'echo "tmux $* TMUX=${TMUX-unset}"');

// Without loadout's BUN_BE_BUN, set for this test run: the loadout that runs
// a shortcut, and the ones it runs, would run as bun itself.
const { BUN_BE_BUN: _, LOADOUT_BUN: __, ...outer } = process.env;
const gitEnv = { ...outer, GIT_CONFIG_GLOBAL: GITCONFIG, GIT_CONFIG_NOSYSTEM: "1" };
writeFileSync(GITCONFIG, "");
function g(...args: string[]) {
  const p = Bun.spawnSync(["git", "-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { env: gitEnv, stderr: "pipe" });
  if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
}
g("-C", SRC, "init", "-q", "-b", "master");
writeFileSync(`${SRC}/dot_a`, "a\n");
g("-C", SRC, "add", "-A");
g("-C", SRC, "commit", "-qm", "init");
// An upstream for chzup's pull to fast-forward from.
g("init", "-q", "--bare", `${WORK}/origin.git`);
g("-C", SRC, "remote", "add", "origin", `${WORK}/origin.git`);
g("-C", SRC, "push", "-q", "-u", "origin", "master");
g("-C", SRC, "worktree", "add", "-q", "-b", "feat", WT);
g("-C", OTHER, "init", "-q", "-b", "main");
// A clone that pushes to origin what chzup's pull then brings into the source.
g("clone", "-q", `${WORK}/origin.git`, `${WORK}/pusher`);
let pushes = 0;
/** A new commit on origin's master; its hash. */
function advanceOrigin() {
  g("-C", `${WORK}/pusher`, "pull", "-q", "--ff-only");
  g("-C", `${WORK}/pusher`, "commit", "-q", "--allow-empty", "-m", `push ${++pushes}`);
  g("-C", `${WORK}/pusher`, "push", "-q", "origin", "master");
  return head(`${WORK}/pusher`);
}
function head(dir: string) {
  return Bun.spawnSync(["git", "-C", dir, "rev-parse", "HEAD"], { env: gitEnv }).stdout.toString().trim();
}
// A command in both checkouts, each saying whose copy it is.
for (const [dir, whose] of [[SRC, "master's"], [WT, "the worktree's"]]) {
  mkdirSync(`${dir}/loadouts/demo/.loadout/bin`, { recursive: true });
  writeFileSync(`${dir}/loadouts/demo/.loadout/bin/demo.ts`, `console.log("${whose} demo", process.argv.slice(2).join(" "));\n`);
}

/**
 * One shortcut, run as its shim runs it, from dir, with the fixture HOME and
 * PATH: its status, stdout, stderr and the calls logged.
 */
function run(dir: string, name: string, args: string[] = [], { source = SRC, extra = {} as Record<string, string> } = {}) {
  writeFileSync(LOG, "");
  const p = Bun.spawnSync(command("chezmoi", name, ...args), {
    cwd: dir,
    env: { ...gitEnv, HOME: H, PATH: `${FAKEBIN}:${process.env.PATH}`, FAKE_SOURCE: source, CHEZMOI_LOG: LOG, ...extra },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: p.exitCode,
    out: p.stdout.toString().replace(/\n+$/, ""),
    err: p.stderr.toString(),
    calls: readFileSync(LOG, "utf8").replace(/\n+$/, ""),
  };
}

for (const [dir, place] of [[H, "outside git"], [SRC, "the main source"], [OTHER, "an unrelated repo"]]) {
  describe(`in ${place}: everything runs loadout chezmoi`, () => {
    test("chzdi -> loadout chezmoi diff, args passed", () => expect(run(dir, "chzdi", [`${H}/.x`]).calls).toBe(`loadout chezmoi diff ${H}/.x`));
    test("chzapnv -> loadout chezmoi apply -nv", () => expect(run(dir, "chzapnv").calls).toBe("loadout chezmoi apply -nv"));
    test("chzap -> loadout chezmoi apply, args passed", () => expect(run(dir, "chzap", ["--force"]).calls).toBe("loadout chezmoi apply --force"));
    test("chzad -> loadout chezmoi add, which writes into the tool folder", () =>
      expect(run(dir, "chzad", [`${H}/.y`]).calls).toBe(`loadout chezmoi add ${H}/.y`));
    test("chzup -> pulls the source, then loadout chezmoi apply", () => {
      const pushed = advanceOrigin();
      const r = run(dir, "chzup");
      expect(r.code).toBe(0);
      expect(r.calls).toBe("loadout chezmoi apply");
      expect(head(SRC)).toBe(pushed);
    });
  });
}

describe("in a feature worktree", () => {
  test("chzdi -> loadout --repo <worktree> chezmoi diff, exit 0", () => {
    const r = run(WT, "chzdi", [`${H}/.x`]);
    expect(r.calls).toBe(`loadout --repo ${WT} chezmoi diff ${H}/.x`);
    expect(r.code).toBe(0);
  });
  test("chzapnv -> loadout --repo <worktree> chezmoi apply -nv", () =>
    expect(run(`${WT}/`, "chzapnv").calls).toBe(`loadout --repo ${WT} chezmoi apply -nv`));
  for (const name of ["chzap", "chzad", "chzup"]) {
    test(`${name} refuses: exits 1, never calls chezmoi, says why and what to run instead`, () => {
      const r = run(WT, name);
      expect(r.code).toBe(1);
      expect(r.calls).toBe("");
      expect(r.err).toContain("would act on master");
      expect(r.err).toContain(`loadout --repo "${WT}" chezmoi apply`);
    });
  }
  test("in a subdirectory: uses the worktree root, not the subdirectory", () => {
    mkdirSync(`${WT}/sub/dir`, { recursive: true });
    expect(run(`${WT}/sub/dir`, "chzdi").calls).toBe(`loadout --repo ${WT} chezmoi diff`);
  });
});

describe("chzup, a pull that can't fast-forward", () => {
  test("no apply, the pull's status", () => {
    advanceOrigin();
    g("-C", SRC, "commit", "-q", "--allow-empty", "-m", "local");
    try {
      const r = run(SRC, "chzup");
      expect(r.code).not.toBe(0);
      expect(r.calls).toBe("");
    } finally {
      g("-C", SRC, "fetch", "-q", "origin");
      g("-C", SRC, "reset", "-q", "--hard", "origin/master");
    }
  });
});

describe("when source-path is a .chezmoiroot folder inside the repo", () => {
  const source = `${SRC}/loadouts`;
  mkdirSync(source, { recursive: true });
  test("still finds the worktree", () => expect(run(WT, "chzdi", [], { source }).calls).toBe(`loadout --repo ${WT} chezmoi diff`));
  test("the main checkout is still not a worktree", () => expect(run(SRC, "chzdi", [], { source }).calls).toBe("loadout chezmoi diff"));
  test("chzap still refuses in the worktree", () => expect(run(WT, "chzap", [], { source }).code).toBe(1));
});

describe("in a bare clone: master's worktree is the source, the others are features", () => {
  const BARE = `${WORK}/bare`;
  g("clone", "-q", "--bare", `${WORK}/origin.git`, BARE);
  g("-C", BARE, "worktree", "add", "-q", `${BARE}/all_worktrees/master`, "master");
  g("-C", BARE, "worktree", "add", "-q", "-b", "bfeat", `${BARE}/all_worktrees/bfeat`);
  const source = `${BARE}/all_worktrees/master`;
  test("a feature worktree of a bare clone is found", () =>
    expect(run(`${BARE}/all_worktrees/bfeat`, "chzdi", [], { source }).calls).toBe(`loadout --repo ${BARE}/all_worktrees/bfeat chezmoi diff`));
  test("master's worktree is the main checkout", () =>
    expect(run(`${BARE}/all_worktrees/master`, "chzdi", [], { source }).calls).toBe("loadout chezmoi diff"));
  test("chzap refuses in a bare clone's feature worktree", () => expect(run(`${BARE}/all_worktrees/bfeat`, "chzap", [], { source }).code).toBe(1));
  test("another repo's worktree isn't a feature of the source", () => expect(run(WT, "chzdi", [], { source }).calls).toBe("loadout chezmoi diff"));
});

describe("chztry", () => {
  const PREVIEW = `${WORK}/runtime/chztry/wt`;
  const extra = { TMUX: "/tmp/outer,1,0", XDG_RUNTIME_DIR: `${WORK}/runtime` };
  const chztry = (dir: string, args: string[]) => run(dir, "chztry", args, { extra });

  test("renders the worktree into a preview home and runs the program with its configs from there", () => {
    const r = chztry(WT, ["sh", "-c", 'echo "cfg=$XDG_CONFIG_HOME zdot=$ZDOTDIR star=$STARSHIP_CONFIG path1=${PATH%%:*} tmux=$TMUX"']);
    expect(r.code).toBe(0);
    // Brings the worktree's build up to date, then renders it, without scripts or externals.
    expect(r.calls).toBe(
      `loadout --repo ${WT} machine explain\n--source ${WT} --destination ${PREVIEW} --persistent-state ${PREVIEW}.boltdb apply --force --exclude scripts,externals`,
    );
    expect(r.out).toBe(`cfg=${PREVIEW}/.config zdot=${PREVIEW}/.config/zsh star=${PREVIEW}/.config/starship.toml path1=${PREVIEW}/.local/bin tmux=/tmp/outer,1,0`);
  });
  test("re-renders from scratch", () => {
    mkdirSync(`${WT}/sub/dir`, { recursive: true });
    mkdirSync(`${PREVIEW}/stale`, { recursive: true });
    chztry(`${WT}/sub/dir`, ["true"]);
    expect(existsSync(`${PREVIEW}/stale`)).toBe(false);
  });
  test("a command's shim runs the worktree's copy, not master's; other files stay as rendered", () => {
    const r = chztry(WT, ["demo", "a b"]);
    expect(r.code).toBe(0);
    expect(r.out).toBe("the worktree's demo a b");
    expect(readFileSync(`${PREVIEW}/.local/bin/demo`, "utf8")).toBe(
      `#!/bin/sh\n# Written by loadout for the command demo; do not edit.\nexec '${LOADOUT}' bun '${WT}/loadouts/demo/.loadout/bin/demo.ts' "$@"\n`,
    );
    expect(readFileSync(`${PREVIEW}/.local/bin/plain`, "utf8")).toContain("bun '/elsewhere/demo.ts'");
  });
  test("tmux gets its own server, outside the current one", () =>
    expect(chztry(WT, ["tmux", "new", "-s", "x"]).out).toBe("tmux -L chztry-wt new -s x TMUX=unset"));
  test("passes the program's failure on", () => expect(chztry(WT, ["sh", "-c", "exit 7"]).code).toBe(7));
  test("outside a worktree: exits 1, renders nothing, says why", () => {
    const r = chztry(OTHER, ["true"]);
    expect(r.code).toBe(1);
    expect(r.calls).toBe("");
    expect(r.err).toContain("not in a feature worktree");
  });
  test("no program: exits 2, prints usage", () => {
    const r = chztry(WT, []);
    expect(r.code).toBe(2);
    expect(r.err).toContain("usage: chztry");
  });
});
