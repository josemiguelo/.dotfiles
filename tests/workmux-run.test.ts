// Tests loadouts/workmux/.loadout/bin/workmux-run.ts, the open and add the
// shell's workmux() hands it. A fake `workmux` logs its arguments; outside
// tmux and Rex the open is #tmux/session's workmuxOpen, in-process, against
// the fake tmux of #tmux/fixture (a server of its own, new-session's attached
// throwaway session only logged), so this never touches your real worktrees
// or tmux state. Uses the real `gum`: it's just a spinner around a command,
// safe to exercise for real.
// Run: loadout bun test tests/workmux-run.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { fixture } from "#tmux/fixture";
import { command } from "./command-fixture.ts";

const f = fixture();
const WORKMUX_LOG = `${f.work}/workmux.log`;
const WT_DIR = `${f.work}/all_worktrees`;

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
  echo "{\\"handle\\":\\"\${WORKMUX_HANDLE:-fake-handle}\\"}" ;;
esac`,
  );
  mkdirSync(`${WT_DIR}/wm-cfg`, { recursive: true });
  mkdirSync(`${WT_DIR}/wm-plain`);
  writeFileSync(`${WT_DIR}/wm-cfg/.workmux.yaml`, "");
});
afterAll(() => f.cleanup());
beforeEach(() => {
  writeFileSync(WORKMUX_LOG, "");
  f.resetCalls();
});

/** workmux-run with $TMUX, $REX_BLOCK and more of the environment as given, from cwd (its $PWD); its exit code. */
function run(env: Record<string, string>, args: string[], cwd = f.work) {
  return Bun.spawnSync(command("workmux", "workmux-run", ...args), {
    cwd,
    env: { ...f.env, PWD: cwd, TMUX: "", REX_BLOCK: "", ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  }).exitCode;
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

describe("usage", () => {
  test("another subcommand: refused", () => {
    expect(run({}, ["list"])).toBe(2);
    expect(cat(WORKMUX_LOG)).toBe("");
  });
});
