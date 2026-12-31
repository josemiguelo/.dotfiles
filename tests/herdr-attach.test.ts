// Tests herdr-attach (loadouts/herdr/.loadout/bin/herdr-attach.ts), what the
// attach mod lists and does: spaces, bench's sessions, the repo's worktrees with
// no space, zoxide's directories. git is the real one, over a throwaway bare repo
// and a normal clone, both with worktrees; `herdr-app`, `zoxide` and bench
// (BENCH_BIN) are fakes.
// Run: loadout bun test tests/herdr-attach.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "herdr-attach-")));
const H = `${WORK}/home`;
const LOG = `${WORK}/log`;
const BENCH = `${WORK}/fake-bench`;
const BENCH_LOG = `${WORK}/bench-log`;
/** Where the tests run herdr-attach. */
const HERE = process.cwd();
const BARE = `${WORK}/proj`;
const WT = (name: string) => `${BARE}/all_worktrees/${name}`;

const git = (...args: string[]) => {
  if (Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", ...args], { stdout: "ignore", stderr: "pipe" }).exitCode !== 0)
    throw new Error(`git ${args.join(" ")} failed`);
};
const cat = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const benchLog = () => cat(BENCH_LOG).replace(/\n+$/, "");
const log = () => cat(LOG).replace(/\n+$/, "");

beforeAll(() => {
  mkdirSync(`${H}/.local/bin`, { recursive: true });
  writeFileSync(
    `${H}/.local/bin/herdr-app`,
    `#!/usr/bin/env bash
printf 'herdr-app' >> "${LOG}"; printf ' [%s]' "$@" >> "${LOG}"; echo >> "${LOG}"
if [[ -e "${WORK}/no-window" ]]; then echo '{"error":"no window is open"}'; exit 1; fi
case "$1 $2" in
"ls ") cat "${WORK}/ls.json" 2>/dev/null || echo '{"spaces":[]}' ;;
"do space.new") echo '{"space":"sp-new","tab":"tb-new"}' ;;
*) echo '{"ok":true}' ;;
esac
`,
  );
  writeFileSync(`${H}/.local/bin/zoxide`, `#!/bin/sh\ncat "${WORK}/zoxide" 2>/dev/null\n`);
  writeFileSync(
    BENCH,
    `#!/usr/bin/env bash
if [[ "$1 $2" == "session list" ]]; then cat "${WORK}/sessions.json" 2>/dev/null
else printf '%s:' "$PWD" >> "${BENCH_LOG}"; printf ' [%s]' "$@" >> "${BENCH_LOG}"; echo >> "${BENCH_LOG}"; fi
if [[ -e "${WORK}/bench-fails" ]]; then echo 'error: a conflict' >&2; exit 1; fi
`,
  );
  for (const f of [`${H}/.local/bin/herdr-app`, `${H}/.local/bin/zoxide`, BENCH]) chmodSync(f, 0o755);
  git("init", "--bare", "-q", BARE);
  git("init", "-q", "-b", "main", `${WORK}/seed`);
  git("-C", `${WORK}/seed`, "commit", "-q", "--allow-empty", "-m", "seed");
  git("-C", `${WORK}/seed`, "push", "-q", BARE, "HEAD:main");
  git("-C", `${WORK}/seed`, "worktree", "add", "-q", "-b", "linked", `${WORK}/linked`);
  for (const name of ["main", "feat", "wip"]) git("-C", BARE, "worktree", "add", "-q", ...(name === "main" ? [] : ["-b", name]), WT(name), "main");
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => {
  for (const f of ["bench-log", "bench-fails", "sessions.json", "ls.json", "no-window", "zoxide"]) rmSync(`${WORK}/${f}`, { force: true });
  writeFileSync(LOG, "");
  bench = BENCH;
});

let out = "";
let err = "";
/** The bench herdr-attach runs. */
let bench = BENCH;
function run(...args: string[]) {
  const p = Bun.spawnSync(command("herdr", "herdr-attach", ...args), {
    env: { HOME: H, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin", BENCH_BIN: bench },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  out = p.stdout.toString();
  err = p.stderr.toString();
  return p.exitCode;
}
const spaces = (...s: { id: string; name: string; folder?: string; active?: boolean }[]) =>
  writeFileSync(`${WORK}/ls.json`, JSON.stringify({ spaces: s.map((x) => ({ tabs: [{ id: `${x.id}-tab`, name: "agent" }], ...x })) }));
const listed = (cwd = WT("main")) => {
  expect(run("list", "--cwd", cwd)).toBe(0);
  return JSON.parse(out) as { kind: string; label: string; detail: string; value: string; current: boolean }[];
};
const summary = (cwd?: string) => listed(cwd).map((e) => `${e.kind}:${e.label}`);

describe("herdr-attach list", () => {
  test("spaces first, in the sidebar's order, the shown one marked", () => {
    spaces({ id: "sp1", name: "api", folder: "/x/api" }, { id: "sp2", name: "web", folder: "/x/web", active: true });
    const all = listed("/nowhere");
    expect(all).toEqual([
      { kind: "space", label: "api", detail: "/x/api", value: "sp1", current: false },
      { kind: "space", label: "web", detail: "/x/web", value: "sp2", current: true },
    ]);
  });
  test("then the repo's worktrees with no space (git's order), labelled as bench names their spaces; the bare repo is left out", () => {
    spaces({ id: "sp1", name: "proj feat", folder: WT("feat") });
    expect(summary()).toEqual(["space:proj feat", "worktree:proj main", "worktree:proj wip"]);
    expect(listed().find((e) => e.label === "proj wip")).toMatchObject({ detail: WT("wip"), value: WT("wip") });
  });
  test("a worktree whose folder a space is in is left out, whatever the space is called", () => {
    spaces({ id: "sp1", name: "renamed", folder: WT("wip") });
    expect(summary()).toEqual(["space:renamed", "worktree:proj feat", "worktree:proj main"]);
  });
  test("worktrees are listed from any worktree of the repo, and from outside a repo there are none", () => {
    expect(summary(WT("wip"))).toEqual(["worktree:proj feat", "worktree:proj main", "worktree:proj wip"]);
    expect(summary(WORK)).toEqual([]);
    expect(run("list")).toBe(0);
    expect(JSON.parse(out)).toEqual([]);
  });
  test("then zoxide's directories scoring 2 or more, minus the ones a space or worktree already is", () => {
    spaces({ id: "sp1", name: "notes", folder: "/z/notes" });
    writeFileSync(`${WORK}/zoxide`, [` 40.0 /z/notes`, ` 12.5 ${WT("wip")}`, ` 5.0 /z/code`, `  1.9 /z/rare`, `  2.0 /z/edge`].join("\n") + "\n");
    expect(summary()).toEqual(["space:notes", "worktree:proj feat", "worktree:proj main", "worktree:proj wip", "dir:code", "dir:edge"]);
  });
  test("a directory whose name a space already has is left out", () => {
    spaces({ id: "sp1", name: "code", folder: "/elsewhere/code" });
    writeFileSync(`${WORK}/zoxide`, " 5.0 /z/code\n");
    expect(summary("/nowhere")).toEqual(["space:code"]);
  });
  test("bench's saved sessions with no open space come after the spaces", () => {
    spaces({ id: "sp1", name: "hq/open", folder: "/x/hq" });
    const session = (id: string, space_id?: string) => ({ id, home_repo: { reading_cwd: "/x/hq" }, space: space_id ? { space_id } : null });
    const all = { sessions: [session("hq/open", "sp1"), session("hq/closed", "sp9"), session("hq/never")] };
    writeFileSync(`${WORK}/sessions.json`, JSON.stringify({ ok: true, data: all }));
    expect(summary()).toEqual(["space:hq/open", "session:hq/closed", "session:hq/never", "worktree:proj feat", "worktree:proj main", "worktree:proj wip"]);
    expect(listed()[1]).toEqual({ kind: "session", label: "hq/closed", detail: "/x/hq", value: "hq/closed", current: false });
    // One it can't read: exit 1, the rest listed.
    writeFileSync(`${WORK}/bench-fails`, "");
    expect(summary("/nowhere")).toEqual(["space:hq/open", "session:hq/closed", "session:hq/never"]);
  });
  test("no bench, or one that fails or prints no JSON: no sessions, the rest listed", () => {
    spaces({ id: "sp1", name: "api" });
    for (const printed of ["", "oops", '{"ok":false,"error":{"code":"STATE_ERROR"}}']) {
      writeFileSync(`${WORK}/sessions.json`, printed);
      expect(summary("/nowhere")).toEqual(["space:api"]);
    }
    bench = "no-such-bench";
    expect(summary("/nowhere")).toEqual(["space:api"]);
  });
  test("no Herdr window: an error", () => {
    writeFileSync(`${WORK}/no-window`, "");
    expect(run("list")).toBe(1);
    expect(err).toContain("herdr-attach:");
  });
  test("bad arguments are the usage", () => {
    expect(run("list", "--cwd")).toBe(1);
    expect(err).toContain("usage:");
    expect(run("list", "--bogus")).toBe(1);
    expect(run()).toBe(1);
  });
});

describe("herdr-attach open", () => {
  test("space: shown", () => {
    spaces({ id: "sp1", name: "api", folder: "/x/api" });
    expect(run("open", "space", "sp1")).toBe(0);
    expect(log().split("\n").pop()).toBe("herdr-app [do] [space.select] [--id] [sp1]");
  });
  test("a space that's gone: an error, nothing shown", () => {
    expect(run("open", "space", "sp9")).toBe(1);
    expect(err).toContain("no Herdr space sp9");
    expect(log()).not.toContain("space.select");
  });
  test("session: bench opens it, by its home and topic", () => {
    expect(run("open", "session", "hq/search")).toBe(0);
    expect(benchLog()).toBe(`${HERE}: [session] [open] [search] [--home] [hq]`);
    for (const bad of ["hq", "/x", "hq/", "a/b/c"]) {
      expect(run("open", "session", bad)).toBe(1);
      expect(err).toContain("isn't a session");
    }
  });
  test("worktree: bench opens it from inside; only a normal clone's main worktree is named", () => {
    expect(run("open", "worktree", WT("wip"))).toBe(0);
    expect(run("open", "worktree", `${WT("main")}/`)).toBe(0);
    expect(run("open", "worktree", `${WORK}/seed`)).toBe(0);
    expect(run("open", "worktree", `${WORK}/linked`)).toBe(0);
    expect(benchLog().split("\n")).toEqual([
      `${WT("wip")}: [session] [open]`,
      `${WT("main")}: [session] [open]`,
      `${WORK}/seed: [session] [open] [seed]`,
      `${WORK}/linked: [session] [open]`,
    ]);
    expect(log()).toBe("");
  });
  test("a worktree that's gone: an error, bench not run", () => {
    expect(run("open", "worktree", `${WORK}/gone`)).toBe(1);
    expect(err).toContain("doesn't exist");
    expect(benchLog()).toBe("");
  });
  test("dir: bench opens it", () => {
    expect(run("open", "dir", "/z/my code")).toBe(0);
    expect(benchLog()).toBe(`${HERE}: [session] [open] [--cwd] [/z/my code]`);
  });
  test("bench's error is passed on; without bench it says so", () => {
    writeFileSync(`${WORK}/bench-fails`, "");
    expect(run("open", "dir", "/z/code")).toBe(1);
    expect(err).toBe("herdr-attach: error: a conflict\n");
    bench = "no-such-bench";
    expect(run("open", "dir", "/z/code")).toBe(1);
    expect(err).toContain("no-such-bench isn't on PATH");
  });
  test("an unknown kind, or a missing value, is the usage", () => {
    expect(run("open", "tab", "x")).toBe(1);
    expect(err).toContain("usage:");
    expect(run("open", "space")).toBe(1);
  });
});
