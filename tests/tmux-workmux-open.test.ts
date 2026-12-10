// tmux-workmux-open: which arguments reach `workmux open`. A fake workmux
// logs its arguments; the fake tmux runs a server of its own (#tmux/fixture)
// and logs its calls, with new-session's attached throwaway session only
// logged, so nothing real is opened or attached. Each case runs the script as
// a fresh process, from a chosen cwd, inside tmux or outside it.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { bareRepo, fixture, git } from "#tmux/fixture";

const f = fixture();
const WORKMUX_LOG = `${f.work}/workmux.log`;
const ATTACH_PID = `${f.work}/attach.pid`;
// A bare repo with two worktrees in a sibling folder, like all_worktrees/.
// feat-cfg has its own .workmux.yaml; feat-plain doesn't.
const REPO = `${f.work}/repo.git`;
const CFG = `${f.work}/all/feat-cfg/.workmux.yaml`;
// A folder outside any repo, for the no-git case.
const LOOSE = `${f.work}/loose`;

beforeAll(() => {
  // Outside tmux, the throwaway session would attach: the fake only logs it.
  // It also leaves the pid it ran as.
  f.fake(
    "tmux",
    `case "$*" in "new-session -s wmboot-"*) printf '%s\\n' "$*" >> "$TMUX_CALLS"; echo "$$" > "${ATTACH_PID}"; exit 0 ;; esac\nexec ${Bun.which("tmux")} -L test "$@"`,
  );
  f.fake("workmux", `printf '%s\\n' "$*" >> "${WORKMUX_LOG}"`);
  bareRepo(REPO);
  git(REPO, "worktree", "add", "-q", "-b", "feat-cfg", `${f.work}/all/feat-cfg`, "main");
  git(REPO, "worktree", "add", "-q", "-b", "feat-plain", `${f.work}/all/feat-plain`, "main");
  writeFileSync(CFG, "");
  mkdirSync(LOOSE);
});
afterAll(() => f.cleanup());

/** Runs the script from dir, inside tmux when tmux is set; what workmux and tmux's new-session got. */
async function run(dir: string, tmux: string | undefined, ...args: string[]) {
  writeFileSync(WORKMUX_LOG, "");
  f.resetCalls();
  const r = await f.run("tmux-workmux-open", args, { cwd: dir, env: { TMUX: tmux } });
  return { ...r, workmux: readFileSync(WORKMUX_LOG, "utf8").trim(), tmux: f.tmuxCalls() };
}

describe("inside tmux", () => {
  test("a worktree with its own .workmux.yaml: passes it with --config", async () => {
    expect((await run(REPO, "fake", "feat-cfg")).workmux).toBe(`open -s --config ${CFG} feat-cfg`);
  });

  test("a worktree without its own file: args unchanged", async () => {
    expect((await run(REPO, "fake", "feat-plain")).workmux).toBe("open -s feat-plain");
  });

  test("several names: args unchanged (one --config would apply to all of them)", async () => {
    expect((await run(REPO, "fake", "feat-cfg", "feat-plain")).workmux).toBe("open -s feat-cfg feat-plain");
  });

  test("flags only: args unchanged", async () => {
    expect((await run(REPO, "fake", "--continue")).workmux).toBe("open -s --continue");
  });

  test("a name that isn't a worktree of this repo: args unchanged", async () => {
    expect((await run(REPO, "fake", "no-such-worktree")).workmux).toBe("open -s no-such-worktree");
  });

  test("outside any git repo: args unchanged, no error", async () => {
    const r = await run(LOOSE, "fake", "feat-cfg");
    expect(r.workmux).toBe("open -s feat-cfg");
    expect(r.code).toBe(0);
  });
});

describe("outside tmux", () => {
  test("a worktree with its own .workmux.yaml: the throwaway session's open gets --config", async () => {
    expect((await run(REPO, undefined, "feat-cfg")).tmux).toContain(`workmux open -s --config ${CFG} feat-cfg >/dev/null`);
  });

  test("a worktree without its own file: the throwaway session's open is unchanged", async () => {
    const r = await run(REPO, undefined, "feat-plain");
    expect(r.tmux).toContain("workmux open -s feat-plain >/dev/null");
    expect(r.tmux).toMatch(/^new-session -s wmboot-\d+ -c \S+repo\.git /m);
  });

  test("the attach replaces the command (exec): the session's name has its pid, and so does tmux", async () => {
    const r = await run(REPO, undefined, "feat-plain");
    const pid = r.tmux.match(/^new-session -s wmboot-(\d+) /m)?.[1];
    expect(pid).toBeDefined();
    expect(readFileSync(ATTACH_PID, "utf8").trim()).toBe(pid!);
  });

  test("args with spaces or quotes are quoted for the session's shell", async () => {
    expect((await run(LOOSE, undefined, "it's", "a b")).tmux).toContain(`workmux open -s 'it'\\''s' 'a b' >/dev/null`);
  });
});

describe("the server", () => {
  test("none running: starts one from $HOME first, with the _bootstrap session", async () => {
    await f.killServer();
    await run(LOOSE, "fake", "feat-plain");
    expect(f.sessions()).toBe("_bootstrap");
    expect(f.tmux("display-message", "-p", "-t", "_bootstrap", "#{pane_current_path}").out).toBe(f.home);
  });
});

test("no arguments: exits 1 and opens nothing", async () => {
  const r = await run(REPO, "fake");
  expect(r.code).toBe(1);
  expect(r.workmux).toBe("");
});
