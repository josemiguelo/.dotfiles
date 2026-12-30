// Tests loadouts/herdr/.loadout/bin/herdr-open.ts and #herdr's tabsFor: the
// space it makes for a worktree, the tabs from its .workmux.yaml, and what it
// refuses. git is the real one; `herdr-app` is a fake in a throwaway $HOME that
// logs its arguments and answers from files.
// Run: loadout bun test tests/herdr-open.test.ts
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tabsFor } from "#herdr";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "herdr-open-")));
const H = `${WORK}/home`;
const LOG = `${WORK}/log`;
const WT = `${WORK}/proj/all_worktrees/feat`;

const git = (...args: string[]) => {
  if (Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", ...args], { stdout: "ignore", stderr: "pipe" }).exitCode !== 0)
    throw new Error(`git ${args.join(" ")} failed`);
};
const cat = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const log = () => cat(LOG).replace(/\n+$/, "");

beforeAll(() => {
  mkdirSync(`${H}/.local/bin`, { recursive: true });
  // herdr-app: `ls` answers $WORK/ls.json, `do space.new`/`tab.new` an id from
  // a counter, `do space.close` fails when $WORK/closed-fails exists, anything
  // else {"ok":true}; none of them when $WORK/no-window is there.
  writeFileSync(
    `${H}/.local/bin/herdr-app`,
    `#!/usr/bin/env bash
printf 'herdr-app' >> "${LOG}"; printf ' [%s]' "$@" >> "${LOG}"; echo >> "${LOG}"
if [[ -e "${WORK}/no-window" ]]; then echo '{"error":"no window is open"}'; exit 1; fi
if [[ "$1" == do ]]; then n=$(cat "${WORK}/n" 2>/dev/null || echo 0); n=$((n + 1)); echo $n > "${WORK}/n"; fi
case "$1 $2" in
"ls ") cat "${WORK}/ls.json" 2>/dev/null || echo '{"spaces":[]}' ;;
"do space.new") echo "{\\"space\\":\\"sp$n\\",\\"tab\\":\\"tb$n\\",\\"terminal\\":\\"t$n\\"}" ;;
"do tab.new") echo "{\\"space\\":\\"sp1\\",\\"tab\\":\\"tb$n\\",\\"terminal\\":\\"t$n\\"}" ;;
*) echo '{"ok":true}' ;;
esac
`,
  );
  chmodSync(`${H}/.local/bin/herdr-app`, 0o755);
  // hc: logs its arguments; fails when $WORK/hc-fails is there.
  writeFileSync(
    `${H}/.local/bin/hc`,
    `#!/usr/bin/env bash
printf 'hc' >> "${LOG}"; printf ' [%s]' "$@" >> "${LOG}"; echo >> "${LOG}"
if [[ -e "${WORK}/hc-fails" ]]; then echo 'no such terminal' >&2; exit 3; fi
`,
  );
  chmodSync(`${H}/.local/bin/hc`, 0o755);
  git("init", "--bare", "-q", `${WORK}/proj`);
  git("init", "-q", "-b", "main", `${WORK}/seed`);
  git("-C", `${WORK}/seed`, "commit", "-q", "--allow-empty", "-m", "seed");
  git("-C", `${WORK}/seed`, "push", "-q", `${WORK}/proj`, "HEAD:main");
  git("-C", `${WORK}/proj`, "worktree", "add", "-q", "-b", "feat", WT, "main");
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => {
  for (const f of ["log", "n", "ls.json", "no-window", "hc-fails"]) rmSync(`${WORK}/${f}`, { force: true });
  rmSync(`${WT}/.workmux.yaml`, { force: true });
  writeFileSync(LOG, "");
});

let out = "";
let err = "";
function run(...args: string[]) {
  const p = Bun.spawnSync(command("herdr", "herdr-open", ...args), {
    env: { HOME: H, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin" },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  out = p.stdout.toString();
  err = p.stderr.toString();
  return p.exitCode;
}
const space = (name: string, id = "sp9") => JSON.stringify({ spaces: [{ id, name, tabs: [{ id: "tb9", name: "agent" }] }] });

describe("tabsFor", () => {
  const tabs = (yaml: string | undefined, opts: { agent?: string } = {}) => tabsFor(yaml, { name: "feat", ...opts });
  test("no file, or an empty one: a shell", () => {
    expect(tabs(undefined)).toEqual([{ name: "shell", focus: true }]);
    expect(tabs("")).toEqual([{ name: "shell", focus: true }]);
  });
  test("a tab per window, in order, with its command", () => {
    expect(tabs("windows:\n  - name: api\n    panes:\n      - command: just api\n  - name: web\n    panes:\n      - command: just web\n        focus: true\n")).toEqual([
      { name: "api", command: "just api", focus: false },
      { name: "web", command: "just web", focus: true },
    ]);
  });
  test("a window with no name is named after its command, or its number", () => {
    const t = tabs("windows:\n  - panes:\n      - command: /usr/bin/tail -f app.log\n  - panes:\n      - focus: false\n");
    expect(t.map((x) => x.name)).toEqual(["tail", "shell"]);
  });
  test("top-level panes are one tab named after the worktree", () => {
    expect(tabs("panes:\n  - command: nvim\n")).toEqual([{ name: "feat", command: "nvim", focus: false }]);
  });
  test("<agent> is what --agent says", () => {
    expect(tabs("windows:\n  - name: agent\n    panes:\n      - command: <agent> --resume\n", { agent: "claude" })[0]!.command).toBe("claude --resume");
  });
  test("<agent> without one is an error", () => {
    expect(() => tabs("windows:\n  - name: agent\n    panes:\n      - command: <agent>\n")).toThrow(/window 'agent' runs <agent>: pass --agent/);
  });
  test("a window with two panes is an error that names it", () => {
    expect(() => tabs("windows:\n  - name: dev\n    panes:\n      - command: a\n      - command: b\n        split: horizontal\n")).toThrow(/window 'dev' has 2 panes/);
  });
  test("windows and panes together, and a malformed list, are errors", () => {
    expect(() => tabs("windows: []\npanes: []\n")).toThrow(/both windows and panes/);
    expect(() => tabs("windows: nope\n")).toThrow(/windows isn't a list/);
    expect(() => tabs("windows:\n  - panes: nope\n")).toThrow(/panes isn't a list/);
  });
});

describe("herdr-open worktree", () => {
  test("makes the space: named like workmux's session, in the worktree, one tab per window", () => {
    writeFileSync(`${WT}/.workmux.yaml`, "windows:\n  - name: agent\n    panes:\n      - command: claude\n  - name: api\n    panes:\n      - command: just api\n");
    expect(run("worktree", WT)).toBe(0);
    expect(out).toBe("sp1\n");
    expect(log()).toBe(
      [
        "herdr-app [ls]",
        `herdr-app [do] [space.new] [--name] [proj feat] [--folder] [${WT}] [--tab] [agent] [--argv] [["zsh","-c","claude"]] [--focus] [false]`,
        `herdr-app [do] [tab.new] [--space] [sp1] [--name] [api] [--folder] [${WT}] [--argv] [["zsh","-c","just api"]] [--focus] [false]`,
      ].join("\n"),
    );
  });
  test("without a .workmux.yaml: one shell tab", () => {
    expect(run("worktree", WT)).toBe(0);
    expect(log()).toContain(`[space.new] [--name] [proj feat] [--folder] [${WT}] [--tab] [shell] [--focus] [false]`);
    expect(log()).not.toContain("--argv");
  });
  test("--select shows the space and the focused tab", () => {
    writeFileSync(`${WT}/.workmux.yaml`, "windows:\n  - name: a\n    panes:\n      - command: x\n  - name: b\n    panes:\n      - command: y\n        focus: true\n");
    expect(run("worktree", WT, "--select")).toBe(0);
    expect(log()).toContain("[space.new]");
    expect(log()).toContain("[--focus] [true]");
    expect(log().split("\n").slice(-2)).toEqual(["herdr-app [do] [space.select] [--id] [sp1]", "herdr-app [do] [tab.select] [--id] [tb2]"]);
  });
  test("--config is the layout, over the worktree's own file", () => {
    writeFileSync(`${WT}/.workmux.yaml`, "windows:\n  - name: own\n    panes:\n      - command: x\n");
    writeFileSync(`${WORK}/layout.yaml`, "windows:\n  - name: shared\n    panes:\n      - command: y\n");
    expect(run("worktree", WT, "--config", `${WORK}/layout.yaml`)).toBe(0);
    expect(log()).toContain("[--tab] [shared]");
    expect(log()).not.toContain("own");
  });
  test("--config naming a file that isn't there is an error", () => {
    expect(run("worktree", WT, "--config", `${WORK}/nope.yaml`)).toBe(1);
    expect(err).toContain("nope.yaml doesn't exist");
    expect(log()).toBe("herdr-app [ls]");
  });
  test("--agent fills <agent>", () => {
    writeFileSync(`${WT}/.workmux.yaml`, "windows:\n  - name: agent\n    panes:\n      - command: <agent>\n");
    expect(run("worktree", WT, "--agent", "claude --name x")).toBe(0);
    expect(log()).toContain('[["zsh","-c","claude --name x"]]');
  });
  test("a space already open is left alone and its id printed", () => {
    writeFileSync(`${WORK}/ls.json`, space("proj feat"));
    expect(run("worktree", WT)).toBe(0);
    expect(out).toBe("sp9\n");
    expect(log()).toBe("herdr-app [ls]");
  });
  test("--select on an open space shows it", () => {
    writeFileSync(`${WORK}/ls.json`, space("proj feat"));
    expect(run("worktree", WT, "--select")).toBe(0);
    expect(log().split("\n").slice(-2)).toEqual(["herdr-app [do] [space.select] [--id] [sp9]", "herdr-app [do] [tab.select] [--id] [tb9]"]);
  });
  test("two spaces of the name are an error, not a guess", () => {
    writeFileSync(`${WORK}/ls.json`, JSON.stringify({ spaces: [{ id: "a", name: "proj feat", tabs: [] }, { id: "b", name: "proj feat", tabs: [] }] }));
    expect(run("worktree", WT)).toBe(1);
    expect(err).toContain("2 Herdr spaces are named 'proj feat'");
  });
  test("Herdr's window not open: the error says so, nothing is made", () => {
    writeFileSync(`${WORK}/no-window`, "");
    expect(run("worktree", WT)).toBe(1);
    expect(err).toContain("no window is open");
    expect(err).toContain("is Herdr's window open?");
  });
  test("a layout it can't follow stops before anything is made", () => {
    writeFileSync(`${WT}/.workmux.yaml`, "windows:\n  - name: dev\n    panes:\n      - command: a\n      - command: b\n");
    expect(run("worktree", WT)).toBe(1);
    expect(err).toContain("window 'dev' has 2 panes");
    expect(log()).toBe("herdr-app [ls]");
  });
  test("a path outside a repository is an error", () => {
    expect(run("worktree", WORK)).toBe(1);
    expect(err).toContain("isn't in a git repository");
  });
  test("herdr-app not installed says how to get it", () => {
    rmSync(`${H}/.local/bin/herdr-app.off`, { force: true });
    const stash = `${H}/.local/bin/herdr-app`;
    Bun.spawnSync(["mv", stash, `${stash}.off`]);
    try {
      expect(run("worktree", WT)).toBe(1);
      expect(err).toContain("herdr-app isn't on PATH");
    } finally {
      Bun.spawnSync(["mv", `${stash}.off`, stash]);
    }
  });
});

describe("herdr-open tab", () => {
  const tab = (...extra: string[]) => run("tab", "--space", "my-change", "--name", "hq feat", "--folder", WT, ...extra);
  test("one more tab in the named space, in the folder, running the command; not shown", () => {
    writeFileSync(`${WORK}/ls.json`, space("my-change", "sp7"));
    expect(tab("--command", "nvim -c G; exec zsh")).toBe(0);
    expect(out).toBe("tb1\n");
    expect(log().split("\n").slice(-2)).toEqual([
      `herdr-app [do] [tab.new] [--space] [sp7] [--name] [hq feat] [--folder] [${WT}] [--argv] [["zsh","-c","nvim -c G; exec zsh"]] [--focus] [false]`,
      `hc [label] [t1] [herdr-open.worktree=${WT}]`,
    ]);
  });
  test("a label that can't be set is an error saying the tab is open", () => {
    writeFileSync(`${WORK}/ls.json`, space("my-change", "sp7"));
    writeFileSync(`${WORK}/hc-fails`, "");
    expect(tab()).toBe(1);
    expect(err).toContain("tab 'hq feat' (tb1) is open but isn't marked as a worktree: hc label t1: no such terminal");
  });
  test("without a command: a shell; --select shows it", () => {
    writeFileSync(`${WORK}/ls.json`, space("my-change", "sp7"));
    expect(tab("--select")).toBe(0);
    expect(log()).not.toContain("--argv");
    expect(log()).toContain(`[tab.new] [--space] [sp7] [--name] [hq feat] [--folder] [${WT}] [--focus] [true]`);
    expect(log()).toContain("[space.select] [--id] [sp7]");
    expect(log()).toContain("[tab.select] [--id] [tb1]");
  });
  test("a space that isn't open is an error", () => {
    expect(tab()).toBe(1);
    expect(err).toContain("'my-change' isn't open");
  });
  test("a tab of that name already there is an error, and nothing is made", () => {
    writeFileSync(`${WORK}/ls.json`, JSON.stringify({ spaces: [{ id: "sp7", name: "my-change", tabs: [{ id: "tb9", name: "hq feat" }] }] }));
    expect(tab()).toBe(1);
    expect(err).toContain("already has a tab named 'hq feat'");
    expect(log()).not.toContain("tab.new");
  });
  test("missing or repeated options are the usage", () => {
    expect(run("tab", "--space", "x", "--name", "y")).toBe(1);
    expect(err).toContain("usage:");
    expect(run("tab", "--space", "x", "--space", "y", "--name", "n", "--folder", WT)).toBe(1);
    expect(run("tab", "--space", "x", "--name", "n", "--folder", WT, "--bogus")).toBe(1);
  });
});

describe("herdr-open close", () => {
  test("closes the worktree's space", () => {
    writeFileSync(`${WORK}/ls.json`, space("proj feat", "sp7"));
    expect(run("close", WT)).toBe(0);
    expect(log().split("\n").pop()).toBe("herdr-app [do] [space.close] [--id] [sp7] [--confirmed] [true]");
  });
  test("one that isn't open is no error", () => {
    expect(run("close", WT)).toBe(0);
    expect(err).toContain("'proj feat' isn't open");
    expect(log()).toBe("herdr-app [ls]");
  });
});

describe("herdr-open worktree, with Herdr's default layout", () => {
  const GLOBAL = `${H}/.config/herdr-open/layout.yaml`;
  const global = (text: string) => {
    mkdirSync(`${H}/.config/herdr-open`, { recursive: true });
    writeFileSync(GLOBAL, text);
  };
  afterEach(() => rmSync(`${H}/.config`, { recursive: true, force: true }));

  test("a worktree with no file gets the default layout windows, <agent> from its agent", () => {
    global("agent: claude\nwindows:\n  - name: agent\n    panes:\n      - command: <agent>\n  - name: repo\n    panes:\n      - {}\n");
    expect(run("worktree", WT)).toBe(0);
    expect(log()).toContain('[--tab] [agent] [--argv] [["zsh","-c","claude"]]');
    expect(log()).toContain("[tab.new] [--space] [sp1] [--name] [repo]");
  });
  test("an old workmux/config.yaml is ignored", () => {
    mkdirSync(`${H}/.config/workmux`, { recursive: true });
    writeFileSync(`${H}/.config/workmux/config.yaml`, "agent: claude\nwindows:\n  - name: legacy\n    panes:\n      - command: x\n");
    expect(run("worktree", WT)).toBe(0);
    expect(log()).toContain("[--tab] [shell]");
    expect(log()).not.toContain("legacy");
  });
  test("the worktree's own file replaces the default windows; its agent wins, else the default one", () => {
    global("agent: claude\nwindows:\n  - name: global\n    panes:\n      - command: x\n");
    writeFileSync(`${WT}/.workmux.yaml`, "agent: gemini\nwindows:\n  - name: agent\n    panes:\n      - command: <agent>\n");
    expect(run("worktree", WT)).toBe(0);
    expect(log()).toContain('[--tab] [agent] [--argv] [["zsh","-c","gemini"]]');
    expect(log()).not.toContain("global");
    rmSync(`${WORK}/log`, { force: true });
    writeFileSync(LOG, "");
    rmSync(`${WORK}/n`, { force: true });
    writeFileSync(`${WT}/.workmux.yaml`, "windows:\n  - name: agent\n    panes:\n      - command: <agent>\n");
    expect(run("worktree", WT)).toBe(0);
    expect(log()).toContain('[["zsh","-c","claude"]]');
  });
  test("--agent beats both", () => {
    global("agent: claude\nwindows:\n  - name: agent\n    panes:\n      - command: <agent>\n");
    expect(run("worktree", WT, "--agent", "codex")).toBe(0);
    expect(log()).toContain('[["zsh","-c","codex"]]');
  });
  test("<agent> with no agent anywhere is still an error", () => {
    global("windows:\n  - name: agent\n    panes:\n      - command: <agent>\n");
    expect(run("worktree", WT)).toBe(1);
    expect(err).toContain("runs <agent>: pass --agent");
  });
  test("$XDG_CONFIG_HOME moves the default layout file", () => {
    mkdirSync(`${WORK}/xdg/herdr-open`, { recursive: true });
    writeFileSync(`${WORK}/xdg/herdr-open/layout.yaml`, "windows:\n  - name: viaxdg\n    panes:\n      - command: x\n");
    const p = Bun.spawnSync(command("herdr", "herdr-open", "worktree", WT), {
      env: { HOME: H, XDG_CONFIG_HOME: `${WORK}/xdg`, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin" },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(p.exitCode).toBe(0);
    expect(log()).toContain("[--tab] [viaxdg]");
  });
});

describe("herdr-open close --label and --if-open", () => {
  test("--label names the space itself, with no git needed for it", () => {
    writeFileSync(`${WORK}/ls.json`, space("gone feat", "sp9"));
    expect(run("close", "--label", "gone feat")).toBe(0);
    expect(log().split("\n").pop()).toBe("herdr-app [do] [space.close] [--id] [sp9] [--confirmed] [true]");
  });
  test("a space that isn't open: --if-open is quiet, plain close warns", () => {
    expect(run("close", "--label", "gone feat", "--if-open")).toBe(0);
    expect(err).toBe("");
    expect(run("close", "--label", "gone feat")).toBe(0);
    expect(err).toContain("'gone feat' isn't open");
  });
  test("--if-open with Herdr's window closed is no error, without it is", () => {
    writeFileSync(`${WORK}/no-window`, "");
    expect(run("close", "--label", "gone feat", "--if-open")).toBe(0);
    expect(err).toBe("");
    expect(run("close", "--label", "gone feat")).toBe(1);
    expect(err).toContain("is Herdr's window open?");
  });
  test("--if-open still closes an open one", () => {
    writeFileSync(`${WORK}/ls.json`, space("proj feat", "sp7"));
    expect(run("close", WT, "--if-open")).toBe(0);
    expect(log().split("\n").pop()).toBe("herdr-app [do] [space.close] [--id] [sp7] [--confirmed] [true]");
  });
});

describe("usage", () => {
  test.each([[[]], [["worktree"]], [["open", "x"]], [["worktree", "a", "b"]], [["worktree", WT, "--bogus"]], [["worktree", WT, "--agent"]], [["worktree", WT, "--config"]], [["close"]], [["close", WT, "--label", "x"]], [["close", "--label"]], [["worktree", WT, "--if-open"]], [["worktree", "--label", "x"]]])("%j", (args) => {
    expect(run(...args)).toBe(1);
    expect(err).toContain("usage: herdr-open");
  });
});
