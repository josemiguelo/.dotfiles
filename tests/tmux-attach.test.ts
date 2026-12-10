// tmux-attach, run as a process against a tmux server of its own
// (#tmux/fixture). Fake fzf and fzf-tmux record what they're given (the list,
// their arguments, their cwd, FZF_DEFAULT_OPTS) and pick $FAKE_CHOICE; fake
// zoxide and workmux give deterministic input without depending on what's
// installed. FAKE_ATTACH makes the fake tmux log attach-session instead of
// attaching; FAKE_CURRENT_SESSION and FAKE_LAST_ATTACHED stand in for what
// tmux only knows with attached clients.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { bareRepo, fixture, git } from "#tmux/fixture";

const SESSION_ICON = "";
const DIR_ICON = "\u{f024b}";
const WORKTREE_ICON = "";

const f = fixture();
const FZF = `${f.work}/fzf`;
const ZOXIDE = `${f.work}/zoxide.txt`;
const LAST_ATTACHED = `${f.work}/last-attached.txt`;
const WORKMUX_LOG = `${f.work}/workmux.log`;
const TMUXINATOR_LOG = `${f.work}/tmuxinator.log`;
const REPO = `${f.work}/repo`;
const SIB = `${f.work}/sib`;
const SOLO = `${f.work}/solo`;

const fakeFzf = `p=\${0##*/}
printf '%s\\n' "$p" >> "${FZF}/picker"
for a; do printf '%s\\0' "$a"; done > "${FZF}/args"
cat > "${FZF}/input"
pwd -P > "${FZF}/pwd"
printf '%s' "$FZF_DEFAULT_OPTS" > "${FZF}/opts"
[ -n "$FAKE_CHOICE" ] && printf '%s\\n' "$FAKE_CHOICE"
exit 0`;
const withWorkmux = () => f.fake("workmux", `printf '%s\\n' "$*" >> "${WORKMUX_LOG}"`);

beforeAll(() => {
  mkdirSync(FZF);
  f.fake("fzf", fakeFzf);
  f.fake("fzf-tmux", fakeFzf);
  f.fake("zoxide", `[ -f "${ZOXIDE}" ] && cat "${ZOXIDE}"; exit 0`);
  withWorkmux();

  // A bare repo with two worktrees.
  bareRepo(REPO);
  git(REPO, "worktree", "add", "-q", `${f.work}/main-wt`, "main");
  git(REPO, "worktree", "add", "-q", "-b", "feature", `${f.work}/feature-wt`, "main");

  // workmux's default worktree folder, beside the repo.
  mkdirSync(`${SIB}/proj__worktrees`, { recursive: true });
  mkdirSync(`${SIB}/elsewhere`);
  git(SIB, "init", "-q", "-b", "main", "proj");
  git(`${SIB}/proj`, "commit", "-q", "--allow-empty", "-m", "seed");
  git(`${SIB}/proj`, "worktree", "add", "-q", "-b", "feat-x", `${SIB}/proj__worktrees/feat-x`, "main");
  git(`${SIB}/proj`, "worktree", "add", "-q", "-b", "feat-y", `${SIB}/proj__worktrees/feat-y`, "main");

  // A repo that is its only worktree.
  git(f.work, "init", "-q", "-b", "main", "solo");
  git(SOLO, "commit", "-q", "--allow-empty", "-m", "seed");
});
afterAll(() => f.cleanup());
afterEach(async () => {
  await f.killServer();
  rmSync(ZOXIDE, { force: true });
  rmSync(LAST_ATTACHED, { force: true });
  withWorkmux();
});

const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const start = (...names: string[]) => names.forEach((name) => f.tmux("new-session", "-d", "-s", name, "-c", f.work));
const zoxide = (...lines: string[]) => writeFileSync(ZOXIDE, `${lines.join("\n")}\n`);

/** Runs tmux-attach [dir]; what the picker got, and what tmux and workmux were asked. */
async function attach(dir?: string, env: Record<string, string | undefined> = {}) {
  rmSync(FZF, { recursive: true, force: true });
  mkdirSync(FZF);
  writeFileSync(WORKMUX_LOG, "");
  f.resetCalls();
  const r = await f.run("tmux-attach", dir === undefined ? [] : [dir], { env: { FAKE_ATTACH: "1", ...env } });
  // Every case ends well: an empty list from a crash would pass otherwise.
  expect(r.code).toBe(0);
  const lines = read(`${FZF}/input`).split("\n").filter(Boolean);
  return {
    ...r,
    lines,
    /** The list without icons, as one string per kind of line. */
    sessions: lines.filter((l) => l.startsWith(`${SESSION_ICON} `)).map((l) => l.slice(l.indexOf(" ") + 1)),
    dirs: lines.filter((l) => l.startsWith(`${DIR_ICON} `)).map((l) => l.slice(l.indexOf(" ") + 1)),
    worktrees: lines.filter((l) => l.startsWith(`${WORKTREE_ICON} `)).map((l) => l.slice(l.indexOf(" ") + 1)),
    dividers: lines.filter((l) => l.includes("─")).length,
    picker: read(`${FZF}/picker`).trim(),
    args: read(`${FZF}/args`).split("\0").slice(0, -1),
    pwd: read(`${FZF}/pwd`).trim(),
    opts: read(`${FZF}/opts`),
    calls: f.tmuxCalls(),
    workmux: read(WORKMUX_LOG).trim(),
  };
}

describe("the server", () => {
  test("spawns a fresh server rooted at $HOME with _bootstrap, then is a no-op", async () => {
    await attach();
    expect((await f.run("tmux-server-cwd")).out.trim()).toBe(f.home);
    expect(f.sessions()).toBe("_bootstrap");
    await attach();
    expect(f.sessions()).toBe("_bootstrap");
  });
});

describe("sessions", () => {
  test("lists a real session, not floating-* scratchpads or _bootstrap", async () => {
    start("_bootstrap", "real-one", "floating-real-one");
    expect((await attach()).sessions).toEqual(["real-one"]);
  });

  test("most recently attached first, never-attached last, floating and bootstrap dropped", async () => {
    // tmux only stamps session_last_attached on a real attach, which a test
    // can't do without a tty, so the fake answers that one query.
    writeFileSync(LAST_ATTACHED, ["100 old", "300 newest", "200 middle", "0 never", "50 floating-x", "10 _bootstrap"].join("\n") + "\n");
    expect((await attach(undefined, { FAKE_LAST_ATTACHED: LAST_ATTACHED })).sessions).toEqual(["newest", "middle", "old", "never"]);
  });
});

describe("zoxide dirs", () => {
  test("a session matches by its exact name or a glyph-prefixed \" <name>\" suffix", async () => {
    start("foo", "bar baz");
    zoxide(" 5.0 /x/foo", " 5.0 /x/baz", " 5.0 /x/nope");
    expect((await attach()).dirs).toEqual(["/x/nope"]);
  });

  test("hides a dir whose session exists, drops the cold ones, keeps spaces, in frecency order", async () => {
    start("existing-dir");
    zoxide(" 5.0 /some/path/existing-dir", " 3.0 /some/path/new-dir", " 0.5 /some/path/cold-dir", " 4.0 /with space/new dir");
    expect((await attach()).dirs).toEqual(["/some/path/new-dir", "/with space/new dir"]);
  });

  test("a dir's session name has its spaces and dots made underscores", async () => {
    start("my_dir_x");
    zoxide(" 5.0 /w/my.dir x");
    expect((await attach()).dirs).toEqual([]);
  });

  test("without zoxide: no dirs", async () => {
    zoxide(" 5.0 /some/path/new-dir");
    rmSync(`${f.fakebin}/zoxide`);
    try {
      expect((await attach()).dirs).toEqual([]);
    } finally {
      f.fake("zoxide", `[ -f "${ZOXIDE}" ] && cat "${ZOXIDE}"; exit 0`);
    }
  });
});

describe("worktrees", () => {
  test("lists the repo's worktrees, prefixed with the project name", async () => {
    expect((await attach(REPO)).worktrees.sort()).toEqual(["repo feature-wt", "repo main-wt"]);
  });

  test("hides a worktree whose session already exists", async () => {
    start("repo feature-wt");
    expect((await attach(REPO)).worktrees).toEqual(["repo main-wt"]);
  });

  test("nothing from inside the floating scratchpad", async () => {
    expect((await attach(REPO, { TMUX: "fake", FAKE_CURRENT_SESSION: "floating-something" })).worktrees).toEqual([]);
  });

  test("nothing when workmux isn't available", async () => {
    rmSync(`${f.fakebin}/workmux`);
    expect((await attach(REPO)).worktrees).toEqual([]);
  });

  test("from <repo>__worktrees beside the repo: its worktrees and the main checkout", async () => {
    expect((await attach(`${SIB}/proj__worktrees`)).worktrees.sort()).toEqual(["proj feat-x", "proj feat-y", "proj proj"]);
  });

  test("a folder outside any repo, not named __worktrees, lists nothing", async () => {
    expect((await attach(`${SIB}/elsewhere`)).worktrees).toEqual([]);
  });

  test("the picker runs in the directory given", async () => {
    expect((await attach(`${SIB}/elsewhere`)).pwd).toBe(`${SIB}/elsewhere`);
  });
});

describe("dividers", () => {
  test("none when there's nothing above (dirs only)", async () => {
    zoxide(" 5.0 /x/d1");
    expect((await attach()).dividers).toBe(0);
  });

  test("none when there's nothing below (sessions only)", async () => {
    start("s1");
    expect((await attach()).dividers).toBe(0);
  });

  test("sessions then dirs: one, between them (dirs alone count as something after sessions)", async () => {
    start("s1");
    zoxide(" 5.0 /x/d1");
    const r = await attach();
    expect(r.dividers).toBe(1);
    expect(r.lines.findIndex((l) => l.includes("─"))).toBe(1);
  });

  test("sessions, worktrees and dirs: two", async () => {
    start("s1");
    zoxide(" 5.0 /x/d1");
    expect((await attach(REPO)).dividers).toBe(2);
  });

  test("worktrees and dirs without sessions: one", async () => {
    zoxide(" 5.0 /x/d1");
    expect((await attach(REPO)).dividers).toBe(1);
  });

  test("sessions and worktrees without dirs: one", async () => {
    start("s1");
    expect((await attach(REPO)).dividers).toBe(1);
  });

  test("a divider picked anyway is a no-op", async () => {
    start("s1");
    zoxide(" 5.0 /x/d1");
    const divider = (await attach()).lines[1];
    const r = await attach(undefined, { FAKE_CHOICE: divider });
    expect(r.code).toBe(0);
    expect(r.calls).not.toContain("attach-session");
    expect(r.calls).not.toContain("new-session -ds");
  });
});

describe("section jumps", () => {
  const binds = (args: string[]) => args.filter((a, i) => args[i - 1] === "--bind" && /^ctrl-[jk]:/.test(a));

  // Runs an emitted bind's transform body for real, under sh -c (what fzf runs
  // transform commands with, NOT bash): pos($s) parses fine in bash but is a
  // syntax error in sh, which reads a bare word immediately followed by "(" as
  // an attempted function definition. A string check on the bind text would
  // never catch that; only running it does.
  const transform = (args: string[], key: string, n: number) => {
    const body = binds(args)
      .find((b) => b.startsWith(`${key}:transform:`))!
      .slice(`${key}:transform:`.length)
      .replaceAll("{n}", String(n));
    return spawnSync("sh", ["-c", body], { encoding: "utf8" }).stdout.trim();
  };

  test("none when only one section has entries", async () => {
    start("s1");
    expect(binds((await attach()).args)).toEqual([]);
  });

  test("none when nothing has entries", async () => {
    const r = await attach();
    expect(r.lines).toEqual([]);
    expect(binds(r.args)).toEqual([]);
  });

  test("three sections: next and previous, wrapping around", async () => {
    start("s1", "s2", "s3");
    zoxide(" 5.0 /x/d1", " 5.0 /x/d2", " 5.0 /x/d3", " 5.0 /x/d4");
    const { args, lines } = await attach(REPO);
    // Layout (1-indexed): s1=1 s2=2 s3=3 div=4 w1=5 w2=6 div=7 d1=8 d2=9 d3=10 d4=11
    // {n} is 0-indexed, so n=0 is s1, n=4 is w1, n=7 is d1.
    expect(lines.length).toBe(11);
    expect(transform(args, "ctrl-j", 0)).toBe("pos(5)"); // sessions to worktrees
    expect(transform(args, "ctrl-j", 4)).toBe("pos(8)"); // worktrees to dirs
    expect(transform(args, "ctrl-j", 7)).toBe("pos(1)"); // dirs wraps to sessions
    // From the MIDDLE of sessions (not its own start): wraps to dirs, not back to sessions' start.
    expect(transform(args, "ctrl-k", 1)).toBe("pos(8)");
    expect(transform(args, "ctrl-k", 4)).toBe("pos(1)"); // worktrees' start to sessions
    expect(transform(args, "ctrl-k", 7)).toBe("pos(5)"); // dirs' start to worktrees
  });

  test("no sessions: worktrees and dirs, both ways land on the other", async () => {
    zoxide(" 5.0 /x/d1");
    const { args, lines } = await attach(SOLO);
    // Layout: w1=1 div=2 d1=3
    expect(lines.length).toBe(3);
    expect(transform(args, "ctrl-j", 0)).toBe("pos(3)");
    expect(transform(args, "ctrl-k", 0)).toBe("pos(3)");
  });
});

describe("what's picked", () => {
  test("a worktree: opens its handle (the last word) with -s", async () => {
    const r = await attach(REPO, { TMUX: "fake", FAKE_CURRENT_SESSION: "s1", FAKE_CHOICE: `${WORKTREE_ICON} repo feature-wt` });
    expect(r.workmux).toBe("open -s feature-wt");
  });

  test("an existing session: goes there", async () => {
    start("existing-dir");
    const r = await attach(undefined, { FAKE_CHOICE: `${SESSION_ICON} existing-dir` });
    expect(r.calls).toContain("attach-session -t existing-dir");
  });

  test("a new directory: a session named by its basename, created there", async () => {
    mkdirSync(`${f.work}/brand-new-dir`, { recursive: true });
    const r = await attach(undefined, { FAKE_CHOICE: `${DIR_ICON} ${f.work}/brand-new-dir` });
    expect(f.sessions()).toContain("brand-new-dir");
    expect(f.tmux("display-message", "-p", "-t", "brand-new-dir", "#{pane_current_path}").out).toBe(`${f.work}/brand-new-dir`);
    expect(r.calls).toContain("attach-session -t brand-new-dir");
  });

  test("a directory matching an existing session reuses it, without a duplicate", async () => {
    start("main-wt");
    const before = f.sessions();
    const r = await attach(undefined, { FAKE_CHOICE: `${DIR_ICON} ${f.work}/main-wt` });
    expect(f.sessions()).toBe(before);
    expect(r.calls).toContain("attach-session -t main-wt");
  });

  describe("tmuxinator", () => {
    beforeAll(() => f.fake("tmuxinator", `printf '%s\\n' "$*" >> "${TMUXINATOR_LOG}"`));
    afterAll(() => rmSync(`${f.fakebin}/tmuxinator`));

    test("a directory with its own .tmuxinator.yml: started from that layout", async () => {
      writeFileSync(TMUXINATOR_LOG, "");
      const dir = `${f.work}/laid-out`;
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}/.tmuxinator.yml`, "");
      const r = await attach(undefined, { FAKE_CHOICE: `${DIR_ICON} ${dir}` });
      expect(read(TMUXINATOR_LOG).trim()).toBe(`start --project-config ${dir}/.tmuxinator.yml --no-attach --suppress-tmux-version-warning --name laid-out`);
      expect(r.calls).not.toContain("new-session -ds");
      expect(r.calls).toContain("attach-session -t laid-out");
    });

    test("a directory with a named layout in ~/.config/tmuxinator: started by name", async () => {
      writeFileSync(TMUXINATOR_LOG, "");
      const dir = `${f.work}/named`;
      mkdirSync(dir, { recursive: true });
      mkdirSync(`${f.home}/.config/tmuxinator`, { recursive: true });
      writeFileSync(`${f.home}/.config/tmuxinator/named.yaml`, "");
      await attach(undefined, { FAKE_CHOICE: `${DIR_ICON} ${dir}` });
      expect(read(TMUXINATOR_LOG).trim()).toBe("start named --no-attach --suppress-tmux-version-warning --name named");
    });
  });

  test("nothing picked: exits 0 and goes nowhere", async () => {
    start("s1");
    const r = await attach();
    expect(r.code).toBe(0);
    expect(r.calls).not.toContain("attach-session");
  });
});

describe("the picker", () => {
  test("fzf-tmux's full-screen popup by default, with theme.sh's FZF_DEFAULT_OPTS", async () => {
    start("one-session");
    const r = await attach(REPO);
    expect(r.picker).toBe("fzf-tmux");
    expect(r.args.slice(0, 3)).toEqual(["-p", "100%,100%", "--reverse"]);
    expect(r.opts).toBe("--fixture-theme");
  });

  test("plain fzf when TMUX_ATTACH_INLINE is set", async () => {
    start("one-session");
    expect((await attach(REPO, { TMUX_ATTACH_INLINE: "1" })).picker).toBe("fzf");
  });

  test("enter ignores a divider and accepts anything else", async () => {
    const { args } = await attach();
    const enter = args.find((a, i) => args[i - 1] === "--bind" && a.startsWith("enter:transform:"))!.slice("enter:transform:".length);
    const run = (line: string) => spawnSync("bash", ["-c", enter.replaceAll("{}", `'${line}'`)], { encoding: "utf8" }).stdout.trim();
    expect(run("───")).toBe("ignore");
    expect(run("x session")).toBe("accept");
  });
});
