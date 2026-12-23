// Tests herdr-attach (loadouts/herdr/.loadout/bin/herdr-attach.ts), what the
// attach mod lists and does: spaces, the repo's worktrees with no space, zoxide's
// directories. git is the real one, over a throwaway bare repo with worktrees;
// `herdr-app` and `zoxide` are fakes in a throwaway $HOME.
// Run: loadout bun test tests/herdr-attach.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "herdr-attach-")));
const H = `${WORK}/home`;
const LOG = `${WORK}/log`;
const BARE = `${WORK}/proj`;
const WT = (name: string) => `${BARE}/all_worktrees/${name}`;

const git = (...args: string[]) => {
  if (Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", ...args], { stdout: "ignore", stderr: "pipe" }).exitCode !== 0)
    throw new Error(`git ${args.join(" ")} failed`);
};
const cat = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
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
  for (const f of ["herdr-app", "zoxide"]) chmodSync(`${H}/.local/bin/${f}`, 0o755);
  git("init", "--bare", "-q", BARE);
  git("init", "-q", "-b", "main", `${WORK}/seed`);
  git("-C", `${WORK}/seed`, "commit", "-q", "--allow-empty", "-m", "seed");
  git("-C", `${WORK}/seed`, "push", "-q", BARE, "HEAD:main");
  for (const name of ["main", "feat", "wip"]) git("-C", BARE, "worktree", "add", "-q", ...(name === "main" ? [] : ["-b", name]), WT(name), "main");
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => {
  for (const f of ["log", "ls.json", "no-window", "zoxide"]) rmSync(`${WORK}/${f}`, { force: true });
  writeFileSync(LOG, "");
});

let out = "";
let err = "";
function run(...args: string[]) {
  const p = Bun.spawnSync(command("herdr", "herdr-attach", ...args), {
    env: { HOME: H, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin" },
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
  test("then the repo's worktrees with no space (git's order), labelled like workmux's session; the bare repo is left out", () => {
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
  test("worktree: its space made, as herdr-open makes it, and shown", () => {
    expect(run("open", "worktree", WT("wip"))).toBe(0);
    expect(log()).toContain(`[space.new] [--name] [proj wip] [--folder] [${WT("wip")}] [--tab] [shell]`);
    expect(log()).toContain("[space.select] [--id] [sp-new]");
  });
  test("worktree with a space already: shown, not rebuilt", () => {
    spaces({ id: "sp1", name: "proj wip", folder: WT("wip") });
    expect(run("open", "worktree", WT("wip"))).toBe(0);
    expect(log()).not.toContain("space.new");
    expect(log()).toContain("[space.select] [--id] [sp1]");
  });
  test("dir: a space named for it, a shell in it, shown", () => {
    expect(run("open", "dir", "/z/code/")).toBe(0);
    expect(log()).toContain("[space.new] [--name] [code] [--folder] [/z/code] [--tab] [shell]");
    expect(log()).toContain("[space.select] [--id] [sp-new]");
  });
  test("dir whose space exists: shown, no second one", () => {
    spaces({ id: "sp1", name: "code", folder: "/z/code" });
    expect(run("open", "dir", "/z/code")).toBe(0);
    expect(log()).not.toContain("space.new");
    expect(log()).toContain("[space.select] [--id] [sp1]");
  });
  test("an unknown kind, or a missing value, is the usage", () => {
    expect(run("open", "tab", "x")).toBe(1);
    expect(err).toContain("usage:");
    expect(run("open", "space")).toBe(1);
  });
});
