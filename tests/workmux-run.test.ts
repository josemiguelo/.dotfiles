// Tests loadouts/workmux/.loadout/bin/workmux-run.ts, the open and add the
// shell's workmux() hands it. A fake `workmux` logs its arguments; outside
// tmux and Rex the open is #tmux/session's workmuxOpen, in-process, against
// the fake tmux of #tmux/fixture (a server of its own, new-session's attached
// throwaway session only logged), so this never touches your real worktrees
// or tmux state. Uses the real `gum`: it's just a spinner around a command,
// safe to exercise for real.
// Also remove|rm|merge, the Herdr terminal's: a fake herdr-open logs what it's
// asked to close.
// Run: loadout bun test tests/workmux-run.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { fixture } from "#tmux/fixture";
import { command } from "./command-fixture.ts";

const f = fixture();
const WORKMUX_LOG = `${f.work}/workmux.log`;
const WT_DIR = `${f.work}/all_worktrees`;
const HERDR_LOG = `${f.work}/herdr-open.log`;
const LIST = `${f.work}/workmux-list.json`;

const cat = (file: string) => {
  try {
    return readFileSync(file, "utf8").replace(/\n+$/, "");
  } catch {
    return "";
  }
};
/** The throwaway sessions' commands outside tmux: what workmuxOpen ran there, its >/dev/null dropped. */
const opened = () =>
  f
    .tmuxCalls()
    .split("\n")
    .filter((c) => c.startsWith("new-session -s wmboot-"))
    .map((c) => c.replace(/^new-session -s wmboot-\d+ -c \S+ /, "").replace(/ >\/dev\/null$/, ""))
    .join("\n");

beforeAll(() => {
  symlinkSync(Bun.which("gum")!, `${f.tools}/gum`);
  // Outside tmux, the throwaway session would attach: the fake only logs it.
  f.fake("tmux", `printf '%s\\n' "$*" >> "$TMUX_CALLS"\ncase "$*" in "new-session -s wmboot-"*) exit 0 ;; esac\nexec ${Bun.which("tmux")} -L test "$@"`);
  // Logs every call; a --headless --json one prints a receipt with
  // $WORKMUX_HANDLE's handle, or fails when $WORKMUX_FAIL is set.
  f.fake(
    "workmux",
    `echo "$*" >> "${WORKMUX_LOG}"
case "$*" in
*--headless*)
  if [ -n "$WORKMUX_FAIL" ]; then echo "simulated headless failure" >&2; exit 1; fi
  if [ -n "$WORKMUX_NO_PATH" ]; then echo "{\\"handle\\":\\"\${WORKMUX_HANDLE:-fake-handle}\\"}"; else echo "{\\"handle\\":\\"\${WORKMUX_HANDLE:-fake-handle}\\",\\"worktree_path\\":\\"${WT_DIR}/\${WORKMUX_HANDLE:-fake-handle}\\"}"; fi ;;
"path "*) if [ -n "$WORKMUX_PATH_FAIL" ]; then echo "no such worktree" >&2; exit 1; fi; echo "${WT_DIR}/$2" ;;
"list --json") if [ -n "$WORKMUX_LIST_FAIL" ]; then exit 1; fi; cat "${LIST}" ;;
remove*|rm*|merge*) [ -n "$WM_GONE" ] && /bin/rm -rf $WM_GONE; exit "\${WORKMUX_EXIT:-0}" ;;
esac`,
  );
  f.fake(
    "herdr-open",
    `echo "$*" >> "${HERDR_LOG}"
if [ -n "$HERDR_OPEN_CWD" ]; then pwd -P > "$HERDR_OPEN_CWD" || exit 1; fi
exit "\${HERDR_OPEN_EXIT:-0}"`,
  );
  mkdirSync(`${WT_DIR}/wm-cfg`, { recursive: true });
  mkdirSync(`${WT_DIR}/wm-plain`);
  writeFileSync(`${WT_DIR}/wm-cfg/.workmux.yaml`, "");
});
afterAll(() => f.cleanup());
beforeEach(() => {
  writeFileSync(WORKMUX_LOG, "");
  writeFileSync(HERDR_LOG, "");
  f.resetCalls();
});

let lastErr = "";
/** workmux-run with $TMUX, $REX_BLOCK and more of the environment as given, from cwd (its $PWD); its exit code (its stderr is lastErr). */
function run(env: Record<string, string>, args: string[], cwd = f.work) {
  const p = Bun.spawnSync(command("workmux", "workmux-run", ...args), {
    cwd,
    env: { ...f.env, PWD: cwd, TMUX: "", REX_BLOCK: "", ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  lastErr = p.stderr.toString();
  return p.exitCode;
}

describe("open, inside tmux", () => {
  test("calls workmux open -s directly with the rest of the args, no throwaway session", () => {
    expect(run({ TMUX: "fake" }, ["open", "wm-some-branch", "--continue"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("open -s wm-some-branch --continue");
    expect(opened()).toBe("");
  });
});

describe("open, outside tmux", () => {
  test("opens multiple names and flags unchanged, in a throwaway session", () => {
    expect(run({}, ["open", "wm-a", "wm-b", "--continue"])).toBe(0);
    expect(opened()).toBe("workmux open -s wm-a wm-b --continue");
  });
  test("no server: starts one from $HOME first", async () => {
    await f.killServer();
    run({}, ["open", "wm-a"]);
    expect(f.sessions()).toBe("_bootstrap");
  });
});

// workmux looks for a project config from the cwd, so run from all_worktrees/
// (no repo above it) it would miss wm-cfg's own file. workmux-run passes it.
describe("open, from a folder of worktrees", () => {
  test("inside tmux: passes the named worktree's .workmux.yaml with --config", () => {
    run({ TMUX: "fake" }, ["open", "wm-cfg"], WT_DIR);
    expect(cat(WORKMUX_LOG)).toBe(`open -s --config ${WT_DIR}/wm-cfg/.workmux.yaml wm-cfg`);
  });
  test("outside tmux: passes the same --config in the throwaway session", () => {
    run({}, ["open", "wm-cfg"], WT_DIR);
    expect(opened()).toBe(`workmux open -s --config ${WT_DIR}/wm-cfg/.workmux.yaml wm-cfg`);
  });
  test("no .workmux.yaml in the worktree: args are unchanged", () => {
    run({ TMUX: "fake" }, ["open", "wm-plain"], WT_DIR);
    expect(cat(WORKMUX_LOG)).toBe("open -s wm-plain");
  });
  test("an explicit --config is left alone", () => {
    run({ TMUX: "fake" }, ["open", "--config", "/other.yaml", "wm-cfg"], WT_DIR);
    expect(cat(WORKMUX_LOG)).toBe("open -s --config /other.yaml wm-cfg");
  });
});

describe("add, inside tmux", () => {
  test("calls workmux add -s directly with the rest of the args, no --headless, no throwaway session", () => {
    expect(run({ TMUX: "fake" }, ["add", "some-branch", "--agent", "claude"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("add -s some-branch --agent claude");
    expect(opened()).toBe("");
  });
});

describe("add, outside tmux", () => {
  test("success: creates headless first, opens the handle from workmux's own JSON", () => {
    expect(run({ WORKMUX_HANDLE: "wm-some-branch" }, ["add", "some-branch"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("add --headless --json some-branch");
    expect(opened()).toBe("workmux open -s wm-some-branch");
  });
  test("headless failure: its exit status, opens nothing", () => {
    expect(run({ WORKMUX_FAIL: "1" }, ["add", "some-branch"])).toBe(1);
    expect(opened()).toBe("");
  });
});

describe("open and add, in a Rex terminal", () => {
  test("open: calls workmux open -s directly", () => {
    run({ REX_BLOCK: "block:1" }, ["open", "wm-some-branch", "--continue"]);
    expect(cat(WORKMUX_LOG)).toBe("open -s wm-some-branch --continue");
  });
  test("open: passes the named worktree's .workmux.yaml with --config", () => {
    run({ REX_BLOCK: "block:1" }, ["open", "wm-cfg"], WT_DIR);
    expect(cat(WORKMUX_LOG)).toBe(`open -s --config ${WT_DIR}/wm-cfg/.workmux.yaml wm-cfg`);
  });
  test("add: calls workmux add -s directly, no --headless; neither opens a throwaway session", () => {
    run({ REX_BLOCK: "block:1" }, ["add", "some-branch"]);
    expect(cat(WORKMUX_LOG)).toBe("add -s some-branch");
    expect(opened()).toBe("");
  });
});

describe("remove and merge, in a Herdr terminal", () => {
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
    const cwdFile = `${f.work}/herdr-open.cwd`;
    expect(run({ WM_GONE: `${WT_DIR}/rm-a`, HERDR_OPEN_CWD: cwdFile }, ["remove", "rm-a"], `${WT_DIR}/rm-a`)).toBe(0);
    expect(cat(HERDR_LOG)).toBe("close --label proj rm-a --if-open");
    expect(cat(cwdFile)).toBe(f.home);
  });
});

describe("open and add, in a Herdr terminal", () => {
  const herdr = { LOADOUT_MUX: "herdr", WORKMUX_HANDLE: "hw-feat" };

  test("add: headless first, then the space, shown; no tmux session", () => {
    expect(run(herdr, ["add", "hw-feat"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("add --headless --json hw-feat");
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/hw-feat --select`);
    expect(opened()).toBe("");
  });
  test("add -a and -b are Herdr's: the agent for the layout, and the space left unshown", () => {
    expect(run(herdr, ["add", "-a", "codex", "-b", "hw-feat", "--base", "dev"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("add --headless --json hw-feat --base dev");
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/hw-feat --agent codex`);
    expect(run(herdr, ["add", "--agent", "gemini", "hw-feat"])).toBe(0);
    expect(cat(HERDR_LOG)).toContain("--agent gemini --select");
  });
  test("add: -a without an agent is an error and makes nothing", () => {
    expect(run(herdr, ["add", "hw-feat", "-a"])).toBe(1);
    expect(lastErr).toContain("-a needs an agent");
    expect(cat(WORKMUX_LOG)).toBe("");
  });
  test("add: a headless failure is its status, and nothing is opened", () => {
    expect(run({ ...herdr, WORKMUX_FAIL: "1" }, ["add", "hw-feat"])).toBe(1);
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("add: a receipt with no worktree_path is an error naming the handle", () => {
    expect(run({ ...herdr, WORKMUX_NO_PATH: "1" }, ["add", "hw-feat"])).toBe(1);
    expect(lastErr).toContain("'hw-feat' has no worktree_path");
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("add: herdr-open failing is its status", () => {
    expect(run({ ...herdr, HERDR_OPEN_EXIT: "1" }, ["add", "hw-feat"])).toBe(1);
  });

  test("open: the named worktree's space, shown", () => {
    expect(run(herdr, ["open", "wm-plain"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("path wm-plain");
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/wm-plain --select`);
    expect(opened()).toBe("");
  });
  test("open --config and --background: the layout passed on, the space left unshown", () => {
    expect(run(herdr, ["open", "wm-plain", "--config", "/x/layout.yaml", "-b"])).toBe(0);
    expect(cat(HERDR_LOG)).toBe(`worktree ${WT_DIR}/wm-plain --config /x/layout.yaml`);
  });
  test.each([["--continue"], ["--new"], ["-s"], ["--prompt"]])("open %s: refused, naming the flag", (flag) => {
    expect(run(herdr, ["open", "wm-plain", flag])).toBe(1);
    expect(lastErr).toContain(`workmux open ${flag} has no Herdr counterpart`);
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("open with two names, none, or --config without a file: refused", () => {
    expect(run(herdr, ["open", "a", "b"])).toBe(1);
    expect(lastErr).toContain("one worktree at a time");
    expect(run(herdr, ["open"])).toBe(1);
    expect(lastErr).toContain("needs a worktree name");
    expect(run(herdr, ["open", "wm-plain", "--config"])).toBe(1);
    expect(lastErr).toContain("--config needs a file");
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("open: an unknown worktree is workmux's own message", () => {
    expect(run({ ...herdr, WORKMUX_PATH_FAIL: "1" }, ["open", "nope"])).toBe(1);
    expect(lastErr).toContain("no such worktree");
    expect(cat(HERDR_LOG)).toBe("");
  });
  test("a terminal that isn't Herdr keeps the other paths: tmux's open -s", () => {
    expect(run({ TMUX: "fake" }, ["open", "wm-plain"])).toBe(0);
    expect(cat(WORKMUX_LOG)).toBe("open -s wm-plain");
    expect(cat(HERDR_LOG)).toBe("");
  });
});

describe("usage", () => {
  test("another subcommand: refused", () => {
    expect(run({}, ["list"])).toBe(2);
    expect(cat(WORKMUX_LOG)).toBe("");
  });
});
