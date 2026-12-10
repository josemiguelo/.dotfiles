// Tests loadouts/rex/.loadout/bin/rex-open.ts: what it lists, the session it
// makes for a directory (with and without a tmuxinator layout) and how it
// opens a worktree. git is the real one; `rex`, `workmux` and `zoxide` are
// fakes in a throwaway $HOME that log their arguments.
// Run: loadout bun test tests/rex-open.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

// realpath: git reports the real path, and on macOS /var is a link to /private/var.
const WORK = realpathSync(mkdtempSync(join(tmpdir(), "rex-open-")));
const H = `${WORK}/home`;
const LOG = `${WORK}/log`;
const CFG_WT = `${WORK}/proj__worktrees/feat-cfg`;
const PLAIN_WT = `${WORK}/proj__worktrees/feat-plain`;
const T = "\t";

const exe = (file: string, text: string) => {
  writeFileSync(file, text);
  chmodSync(file, 0o755);
};
const cat = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const log = () => cat(LOG).replace(/\n+$/, "");
const git = (...args: string[]) => {
  if (Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", ...args], { stdout: "ignore", stderr: "pipe" }).exitCode !== 0)
    throw new Error(`git ${args.join(" ")} failed`);
};

beforeAll(() => {
  mkdirSync(`${H}/.local/bin`, { recursive: true });
  mkdirSync(`${H}/.local/lib`);
  mkdirSync(`${H}/.config/tmuxinator`, { recursive: true });
  writeFileSync(`${H}/.local/lib/brew-prefix.sh`, `BREW_PREFIX=${WORK}/brew\n`);
  // rex: $WORK/sessions holds the open sessions' JSON; `new` prints a new id.
  exe(
    `${H}/.local/bin/rex`,
    `#!/usr/bin/env bash
printf 'rex' >> "${LOG}"; printf ' [%s]' "$@" >> "${LOG}"; echo >> "${LOG}"
case "$1 $2" in
"ls --json") echo "{\\"sessions\\":[$(cat "${WORK}/sessions" 2>/dev/null)]}" ;;
"new "*) echo '{"session_id":"session:new"}' ;;
"do session.select") [[ ! -e "${WORK}/no-remote" ]] ;;
esac
`,
  );
  exe(`${H}/.local/bin/workmux`, `#!/usr/bin/env bash\necho "workmux backend=$WORKMUX_BACKEND cwd=$PWD $*" >> "${LOG}"\n`);
  exe(`${H}/.local/bin/zoxide`, `#!/bin/sh\ncat "${WORK}/zoxide" 2>/dev/null\n`);
  // A bare repo with two worktrees in a sibling folder, like workmux's.
  git("init", "--bare", "-q", `${WORK}/proj`);
  git("init", "-q", "-b", "main", `${WORK}/seed`);
  git("-C", `${WORK}/seed`, "commit", "-q", "--allow-empty", "-m", "seed");
  git("-C", `${WORK}/seed`, "push", "-q", `${WORK}/proj`, "HEAD:main");
  git("-C", `${WORK}/proj`, "worktree", "add", "-q", "-b", "feat-cfg", CFG_WT, "main");
  git("-C", `${WORK}/proj`, "worktree", "add", "-q", "-b", "feat-plain", PLAIN_WT, "main");
  writeFileSync(`${CFG_WT}/.workmux.yaml`, "");
  for (const dir of ["plain", "named", "own", "elsewhere"]) mkdirSync(`${WORK}/${dir}`);
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

function reset() {
  for (const f of ["log", "sessions", "no-remote", "zoxide"]) rmSync(`${WORK}/${f}`, { force: true });
  for (const f of readdirSync(`${H}/.config/tmuxinator`)) rmSync(`${H}/.config/tmuxinator/${f}`);
  writeFileSync(LOG, "");
}

let err = "";
/** rex-open with a bare PATH, as the Rex server runs it; its exit code, stdout returned in `out`. */
let out = "";
function run(...args: string[]) {
  const p = Bun.spawnSync(command("rex", "rex-open", ...args), {
    env: { HOME: H, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin" },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  out = p.stdout.toString();
  err = p.stderr.toString();
  return p.exitCode;
}

describe("list", () => {
  test("worktrees and zoxide directories, never calling rex", () => {
    reset();
    writeFileSync(`${WORK}/zoxide`, ` 9.0 ${WORK}/my dir.x\n 1.0 ${WORK}/rare\n`);
    expect(run("list", CFG_WT)).toBe(0);
    expect(out).toContain(`worktree${T}${CFG_WT}${T}proj feat-cfg${T}${CFG_WT}`);
    expect(out).toContain(`dir${T}${WORK}/my dir.x${T}my_dir_x${T}${WORK}/my dir.x`);
    expect(out).not.toContain(`${WORK}/rare`);
    expect(out).not.toContain(`${T}${WORK}/proj${T}`);
    expect(log()).toBe("");
  });
  test("from the worktrees folder: still lists them", () => {
    expect(run("list", `${WORK}/proj__worktrees`)).toBe(0);
    expect(out).toContain("proj feat-plain");
  });
  test("outside a repo: no worktrees", () => {
    expect(run("list", WORK)).toBe(0);
    expect(out.split("\n").filter((l) => l.startsWith("worktree")).length).toBe(0);
  });
});

describe("dir", () => {
  test("a new session in the directory, and shows it", () => {
    reset();
    expect(run("dir", `${WORK}/plain`)).toBe(0);
    expect(log()).toContain(`rex [new] [plain] [-c] [${WORK}/plain] [--json]`);
    expect(log()).toContain("rex [do] [session.select] [session_id=session:new]");
  });
  test("an open session of that name: no second one, shows it", () => {
    reset();
    writeFileSync(`${WORK}/sessions`, '{"session_id":"session:old","label":"plain"}\n');
    expect(run("dir", `${WORK}/plain`)).toBe(0);
    expect(log()).not.toContain("[new]");
    expect(log()).toContain("[session_id=session:old]");
  });
  test("switching refused: fails, so the message stays, and says how to switch with this OS's key", () => {
    reset();
    writeFileSync(`${WORK}/no-remote`, "");
    expect(run("dir", `${WORK}/plain`)).toBe(1);
    expect(err).toContain(`switch to it with ${process.platform === "darwin" ? "cmd+k" : "ctrl+k"}`);
  });
  test("a layout: windows as tabs, at the layout's root (~ expanded) or a window's own", () => {
    reset();
    writeFileSync(
      `${H}/.config/tmuxinator/named.yml`,
      `name: named
root: ~/layout-root

windows:
  - repo: nvim
  - shell:
  - other:
      root: ${WORK}/elsewhere
`,
    );
    expect(run("dir", `${WORK}/named`)).toBe(0);
    expect(log()).toContain(
      `rex [new] [named] [--window] [repo] [-c] [${H}/layout-root] [--interactive] [--json] [--] [zsh] [-c] [nvim; exec /bin/zsh]`,
    );
    expect(log()).toContain(`rex [window] [new] [-s] [session:new] [shell] [-c] [${H}/layout-root] [--focus=false]`);
    expect(log().split("\n").find((l) => l.includes("[shell]"))).not.toContain("[--]");
    expect(log()).toContain(`rex [window] [new] [-s] [session:new] [other] [-c] [${WORK}/elsewhere] [--focus=false]`);
  });
  test("the directory's own .tmuxinator.yml wins; no root means the directory; its command as written", () => {
    reset();
    writeFileSync(`${WORK}/own/.tmuxinator.yml`, "name: x\nwindows:\n  - mine: ls -la\n");
    writeFileSync(`${H}/.config/tmuxinator/own.yml`, "name: own\nwindows:\n  - theirs: pwd\n");
    expect(run("dir", `${WORK}/own`)).toBe(0);
    expect(log()).toContain(`[--window] [mine] [-c] [${WORK}/own]`);
    expect(log()).toContain("[ls -la; exec /bin/zsh]");
  });
});

describe("worktree", () => {
  test("workmux opens it in Rex, with the worktree's own .workmux.yaml", () => {
    reset();
    expect(run("worktree", CFG_WT)).toBe(0);
    expect(log()).toBe(`workmux backend=rex cwd=${CFG_WT} open -s --config ${CFG_WT}/.workmux.yaml feat-cfg`);
  });
  test("without one: no --config", () => {
    reset();
    expect(run("worktree", PLAIN_WT)).toBe(0);
    expect(log()).toBe(`workmux backend=rex cwd=${PLAIN_WT} open -s feat-plain`);
  });
});

describe("usage", () => {
  test("an unknown subcommand: usage", () => {
    reset();
    expect(run("nonsense")).toBe(2);
  });
});
