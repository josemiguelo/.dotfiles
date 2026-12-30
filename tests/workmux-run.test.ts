// Tests loadouts/workmux/.loadout/bin/workmux-run.ts: headless workmux
// operations paired with herdr-open for Herdr spaces. A fake `workmux` and
// `herdr-open` log their arguments and environment in a throwaway directory.
// Uses the real `gum`: it's just a spinner around a command, safe to run.
// Run: loadout bun test tests/workmux-run.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "workmux-run-")));
const HOME = `${WORK}/home`;
const TOOLS = `${WORK}/bin`;
const WORKMUX_LOG = `${WORK}/workmux.log`;
const ENV_LOG = `${WORK}/workmux.env`;
const WT_DIR = `${WORK}/all_worktrees`;
const HERDR_LOG = `${WORK}/herdr-open.log`;
const LIST = `${WORK}/workmux-list.json`;

const cat = (file: string) => {
  try {
    return readFileSync(file, "utf8").replace(/\n+$/, "");
  } catch {
    return "";
  }
};

function fake(name: string, body: string) {
  writeFileSync(`${TOOLS}/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(`${TOOLS}/${name}`, 0o755);
}

beforeAll(() => {
  mkdirSync(HOME, { recursive: true });
  mkdirSync(TOOLS, { recursive: true });
  symlinkSync(Bun.which("gum")!, `${TOOLS}/gum`);
  fake(
    "workmux",
    `echo "$*" >> "${WORKMUX_LOG}"
printf 'TMUX=%s KITTY_WINDOW_ID=%s KITTY_LISTEN_ON=%s WORKMUX_BACKEND=%s\\n' "$TMUX" "$KITTY_WINDOW_ID" "$KITTY_LISTEN_ON" "$WORKMUX_BACKEND" >> "${ENV_LOG}"
case "$*" in
*--headless*)
  if [ -n "$WORKMUX_FAIL" ]; then echo "simulated headless failure" >&2; exit 1; fi
  if [ -n "$WORKMUX_NO_PATH" ]; then echo "{\\"handle\\":\\"\${WORKMUX_HANDLE:-fake-handle}\\"}"; else echo "{\\"handle\\":\\"\${WORKMUX_HANDLE:-fake-handle}\\",\\"worktree_path\\":\\"${WT_DIR}/\${WORKMUX_HANDLE:-fake-handle}\\"}"; fi ;;
"path "*) if [ -n "$WORKMUX_PATH_FAIL" ]; then echo "no such worktree" >&2; exit 1; fi; echo "${WT_DIR}/$2" ;;
"list --json") if [ -n "$WORKMUX_LIST_FAIL" ]; then exit 1; fi; cat "${LIST}" ;;
remove*|rm*|merge*) [ -n "$WM_GONE" ] && /bin/rm -rf $WM_GONE; exit "\${WORKMUX_EXIT:-0}" ;;
esac`,
  );
  fake(
    "herdr-open",
    `echo "$*" >> "${HERDR_LOG}"
if [ -n "$HERDR_OPEN_CWD" ]; then pwd -P > "$HERDR_OPEN_CWD" || exit 1; fi
exit "\${HERDR_OPEN_EXIT:-0}"`,
  );
  mkdirSync(`${WT_DIR}/wm-plain`, { recursive: true });
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => {
  writeFileSync(WORKMUX_LOG, "");
  writeFileSync(ENV_LOG, "");
  writeFileSync(HERDR_LOG, "");
});

let lastErr = "";
function run(env: Record<string, string>, args: string[], cwd = WORK) {
  const p = Bun.spawnSync(command("workmux", "workmux-run", ...args), {
    cwd,
    env: { HOME, PATH: `${TOOLS}:/usr/bin:/bin`, PWD: cwd, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  lastErr = p.stderr.toString();
  return p.exitCode;
}

describe("remove and merge", () => {
  const entry = (handle: string, main = false) => ({ project: "proj", handle, path: `${WT_DIR}/${handle}`, is_main: main });
  const list = (...handles: string[]) => writeFileSync(LIST, JSON.stringify([entry("main", true), ...handles.map((h) => entry(h))]));
  beforeEach(() => {
    for (const h of ["rm-a", "rm-b"]) mkdirSync(`${WT_DIR}/${h}`, { recursive: true });
    list("rm-a", "rm-b");
  });

  test("a removed worktree's space is closed, by its label, and no other", () => {
    expect(run({ WM_GONE: `${WT_DIR}/rm-a` }, ["remove", "rm-a"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("list --json\nremove rm-a");
    expect(cat(HERDR_LOG)).toBe("close --label proj rm-a --if-open");
  });
  test("rm and merge too, with their args as they are; the main worktree is never closed", () => {
    expect(run({ WM_GONE: `${WT_DIR}/rm-a ${WT_DIR}/rm-b` }, ["rm", "rm-a", "rm-b", "-f"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toContain("rm rm-a rm-b -f");
    expect(cat(HERDR_LOG)).toBe("close --label proj rm-a --if-open\nclose --label proj rm-b --if-open");
    mkdirSync(`${WT_DIR}/rm-a`);
    mkdirSync(`${WT_DIR}/rm-b`);
    writeFileSync(HERDR_LOG, "");
    expect(run({ WM_GONE: `${WT_DIR}/rm-b` }, ["merge", "rm-b", "--into", "main"])).toBe(0);
    expect(cat(HERDR_LOG)).toBe("close --label proj rm-b --if-open");
  });
  test("a worktree workmux keeps (merge_keep) keeps its space", () => {
    expect(run({}, ["merge", "rm-a"])).toBe(0);
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("workmux failing with the worktree still there: its exit status, nothing closed", () => {
    expect(run({ WORKMUX_EXIT: "3" }, ["remove", "rm-a"])).toBe(3);
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("workmux failing after removing one: its status, and that one is closed", () => {
    expect(run({ WM_GONE: `${WT_DIR}/rm-a`, WORKMUX_EXIT: "3" }, ["remove", "rm-a", "rm-b"])).toBe(3);
    expect(cat(HERDR_LOG)).toBe("close --label proj rm-a --if-open");
  });
  test("no list (not in a project): workmux still runs, its status, nothing closed", () => {
    expect(run({ WORKMUX_LIST_FAIL: "1", WORKMUX_EXIT: "1" }, ["remove", "x"])).toBe(1);
    expect(cat(WORKMUX_LOG)).toBe("list --json\nremove x");
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("herdr-open failing: that status when workmux succeeded", () => {
    expect(run({ WM_GONE: `${WT_DIR}/rm-a`, HERDR_OPEN_EXIT: "1" }, ["remove", "rm-a"])).toBe(1);
  });
  test("removing the worktree the command was run from runs herdr-open from $HOME, not the deleted cwd", () => {
    const cwdFile = `${WORK}/herdr-open.cwd`;
    expect(run({ WM_GONE: `${WT_DIR}/rm-a`, HERDR_OPEN_CWD: cwdFile }, ["remove", "rm-a"], `${WT_DIR}/rm-a`)).toBe(0);
    expect(cat(HERDR_LOG)).toBe("close --label proj rm-a --if-open");
    expect(cat(cwdFile)).toBe(HOME);
  });
  test("strips terminal markers so workmux remove works from kitty or tmux", () => {
    expect(
      run({ KITTY_WINDOW_ID: "1", KITTY_LISTEN_ON: "unix:/tmp/k", TMUX: "/tmp/t,1,0", WORKMUX_BACKEND: "tmux", WM_GONE: `${WT_DIR}/rm-a` }, [
        "remove",
        "rm-a",
      ]),
    ).toBe(0);
    for (const line of cat(ENV_LOG).split("\n")) expect(line).toBe("TMUX= KITTY_WINDOW_ID= KITTY_LISTEN_ON= WORKMUX_BACKEND=");
  });
});

describe("open and add", () => {
  const base = { WORKMUX_HANDLE: "hw-feat" };

  test("add: headless first, then the space, shown", () => {
    expect(run(base, ["add", "hw-feat"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("add --headless --json hw-feat");
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/hw-feat --select`);
  });
  test("add --headless: passes the flag once and opens no Herdr space", () => {
    expect(run(base, ["add", "hw-feat", "--headless"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("add hw-feat --headless");
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("add works from kitty (no Herdr terminal marker) and strips kitty env", () => {
    expect(run({ ...base, KITTY_WINDOW_ID: "42", KITTY_LISTEN_ON: "unix:/tmp/k" }, ["add", "hw-feat"])).toBe(0);
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/hw-feat --select`);
    expect(cat(ENV_LOG)).toBe("TMUX= KITTY_WINDOW_ID= KITTY_LISTEN_ON= WORKMUX_BACKEND=");
  });
  test("add -a and -b are Herdr's: the agent for the layout, and the space left unshown", () => {
    expect(run(base, ["add", "-a", "codex", "-b", "hw-feat", "--base", "dev"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("add --headless --json hw-feat --base dev");
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/hw-feat --agent codex`);
    expect(run(base, ["add", "--agent", "gemini", "hw-feat"])).toBe(0);
    expect(cat(HERDR_LOG)).toContain("--agent gemini --select");
  });
  test("add: -a without an agent is an error and makes nothing", () => {
    expect(run(base, ["add", "hw-feat", "-a"])).toBe(1);
    expect(lastErr).toContain("-a needs an agent");
    expect(cat(WORKMUX_LOG)).toBe("");
  });
  test("add: a headless failure is its status, and nothing is opened", () => {
    expect(run({ ...base, WORKMUX_FAIL: "1" }, ["add", "hw-feat"])).toBe(1);
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("add: a receipt with no worktree_path is an error naming the handle", () => {
    expect(run({ ...base, WORKMUX_NO_PATH: "1" }, ["add", "hw-feat"])).toBe(1);
    expect(lastErr).toContain("'hw-feat' has no worktree_path");
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("add: herdr-open failing is its status", () => {
    expect(run({ ...base, HERDR_OPEN_EXIT: "1" }, ["add", "hw-feat"])).toBe(1);
  });

  test("open: the named worktree's space, shown", () => {
    expect(run(base, ["open", "wm-plain"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("path wm-plain");
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/wm-plain --select`);
  });
  test("open --config and --background: the layout passed on, the space left unshown", () => {
    expect(run(base, ["open", "wm-plain", "--config", "/x/layout.yaml", "-b"])).toBe(0);
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/wm-plain --config /x/layout.yaml`);
  });
  test.each([["--continue"], ["--new"], ["-s"], ["--prompt"]])("open %s: refused, naming the flag", (flag) => {
    expect(run(base, ["open", "wm-plain", flag])).toBe(1);
    expect(lastErr).toContain(`workmux open ${flag} has no Herdr counterpart`);
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("open with two names, none, or --config without a file: refused", () => {
    expect(run(base, ["open", "a", "b"])).toBe(1);
    expect(lastErr).toContain("one worktree at a time");
    expect(run(base, ["open"])).toBe(1);
    expect(lastErr).toContain("needs a worktree name");
    expect(run(base, ["open", "wm-plain", "--config"])).toBe(1);
    expect(lastErr).toContain("--config needs a file");
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("open: an unknown worktree is workmux's own message", () => {
    expect(run({ ...base, WORKMUX_PATH_FAIL: "1" }, ["open", "nope"])).toBe(1);
    expect(lastErr).toContain("no such worktree");
    expect(cat(HERDR_LOG)).toBe("");
  });
});

describe("usage", () => {
  test("another subcommand: refused", () => {
    expect(run({}, ["list"])).toBe(2);
    expect(cat(WORKMUX_LOG)).toBe("");
  });
});
