// Tests loadouts/workmux/.loadout/bin/workmux-run.ts, the open and add the
// shell's workmux() hands it: fakes `workmux` (on PATH) and tmux-workmux-open
// (in a throwaway $HOME's ~/.local/bin, where it's called by path), so this
// never touches your real worktrees or tmux state. Uses the real `gum`: it's
// just a spinner around a command, safe to exercise for real.
// Run: loadout bun test tests/workmux-run.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "workmux-run-")));
const H = `${WORK}/home`;
const FAKEBIN = `${WORK}/fakebin`;
const OPEN_LOG = `${WORK}/tmux-workmux-open.log`;
const WORKMUX_LOG = `${WORK}/workmux.log`;
const WT_DIR = `${WORK}/all_worktrees`;

const exe = (file: string, text: string) => {
  writeFileSync(file, text);
  chmodSync(file, 0o755);
};
const cat = (file: string) => {
  try {
    return readFileSync(file, "utf8").replace(/\n+$/, "");
  } catch {
    return "";
  }
};

beforeAll(() => {
  mkdirSync(`${H}/.local/bin`, { recursive: true });
  mkdirSync(FAKEBIN);
  exe(`${H}/.local/bin/tmux-workmux-open`, `#!/bin/sh\necho "$*" >> "${OPEN_LOG}"\n`);
  // Logs every call; a --headless --json one prints a receipt with
  // $WORKMUX_HANDLE's handle, or fails when $WORKMUX_FAIL is set.
  exe(
    `${FAKEBIN}/workmux`,
    `#!/bin/sh
echo "$*" >> "${WORKMUX_LOG}"
case "$*" in
*--headless*)
  if [ -n "$WORKMUX_FAIL" ]; then echo "simulated headless failure" >&2; exit 1; fi
  echo "{\\"handle\\":\\"\${WORKMUX_HANDLE:-fake-handle}\\"}" ;;
esac
`,
  );
  mkdirSync(`${WT_DIR}/wm-cfg`, { recursive: true });
  mkdirSync(`${WT_DIR}/wm-plain`);
  writeFileSync(`${WT_DIR}/wm-cfg/.workmux.yaml`, "");
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => {
  writeFileSync(OPEN_LOG, "");
  writeFileSync(WORKMUX_LOG, "");
});

/** workmux-run with $TMUX, $REX_BLOCK and more of the environment as given, from cwd (its $PWD); its exit code. */
function run(env: Record<string, string>, args: string[], cwd = WORK) {
  return Bun.spawnSync(command("workmux", "workmux-run", ...args), {
    cwd,
    env: { HOME: H, PATH: `${FAKEBIN}:${process.env.PATH}`, PWD: cwd, TMUX: "", REX_BLOCK: "", ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  }).exitCode;
}

describe("open, inside tmux", () => {
  test("calls workmux open -s directly with the rest of the args, not tmux-workmux-open", () => {
    run({ TMUX: "fake" }, ["open", "wm-some-branch", "--continue"]);
    expect(cat(WORKMUX_LOG)).toBe("open -s wm-some-branch --continue");
    expect(cat(OPEN_LOG)).toBe("");
  });
});

describe("open, outside tmux", () => {
  test("forwards multiple names and flags to tmux-workmux-open unchanged", () => {
    run({}, ["open", "wm-a", "wm-b", "--continue"]);
    expect(cat(OPEN_LOG)).toBe("wm-a wm-b --continue");
  });
});

// workmux looks for a project config from the cwd, so run from all_worktrees/
// (no repo above it) it would miss wm-cfg's own file. workmux-run passes it.
describe("open, from a folder of worktrees", () => {
  test("inside tmux: passes the named worktree's .workmux.yaml with --config", () => {
    run({ TMUX: "fake" }, ["open", "wm-cfg"], WT_DIR);
    expect(cat(WORKMUX_LOG)).toBe(`open -s --config ${WT_DIR}/wm-cfg/.workmux.yaml wm-cfg`);
  });
  test("outside tmux: passes the same --config to tmux-workmux-open", () => {
    run({}, ["open", "wm-cfg"], WT_DIR);
    expect(cat(OPEN_LOG)).toBe(`--config ${WT_DIR}/wm-cfg/.workmux.yaml wm-cfg`);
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
  test("calls workmux add -s directly with the rest of the args, no --headless, not tmux-workmux-open", () => {
    run({ TMUX: "fake" }, ["add", "some-branch", "--agent", "claude"]);
    expect(cat(WORKMUX_LOG)).toBe("add -s some-branch --agent claude");
    expect(cat(OPEN_LOG)).toBe("");
  });
});

describe("add, outside tmux", () => {
  test("success: creates headless first, hands off with the handle from workmux's own JSON", () => {
    run({ WORKMUX_HANDLE: "wm-some-branch" }, ["add", "some-branch"]);
    expect(cat(WORKMUX_LOG)).toContain("add --headless --json some-branch");
    expect(cat(OPEN_LOG)).toBe("wm-some-branch");
  });
  test("headless failure: its exit status, never hands off", () => {
    expect(run({ WORKMUX_FAIL: "1" }, ["add", "some-branch"])).not.toBe(0);
    expect(cat(OPEN_LOG)).toBe("");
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
  test("add: calls workmux add -s directly, no --headless; neither goes through tmux-workmux-open", () => {
    run({ REX_BLOCK: "block:1" }, ["add", "some-branch"]);
    expect(cat(WORKMUX_LOG)).toBe("add -s some-branch");
    expect(cat(OPEN_LOG)).toBe("");
  });
});

describe("usage", () => {
  test("another subcommand: refused", () => {
    expect(run({}, ["list"])).toBe(2);
    expect(cat(WORKMUX_LOG)).toBe("");
  });
});
