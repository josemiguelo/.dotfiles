// Tests herdr-commands (loadouts/herdr/.loadout/bin/herdr-commands.ts), the
// command palette's registry for the Herdr app's `commands` mod: how it reads
// the registry, and the tab a command runs in, including the script that tab
// runs, executed here for real against a fake `herdr-app`.
// Run: loadout bun test tests/herdr-commands.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";
import { scriptFor } from "../loadouts/herdr/.loadout/bin/herdr-commands.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "herdr-commands-test-")));
const H = `${WORK}/home`;
const LOG = `${WORK}/log`;
const REG = `${WORK}/commands`;
const cat = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const log = () => cat(LOG).replace(/\n+$/, "");

beforeAll(() => {
  mkdirSync(`${H}/.local/bin`, { recursive: true });
  // herdr-app: `ls` answers $WORK/ls.json, `do space.new` a space and tab id, `do tab.new` a tab id, anything else {"ok":true}; all logged.
  writeFileSync(
    `${H}/.local/bin/herdr-app`,
    `#!/usr/bin/env bash
printf 'herdr-app' >> "${LOG}"; printf ' [%s]' "$@" >> "${LOG}"; echo >> "${LOG}"
case "$1 $2" in
"ls ") cat "${WORK}/ls.json" 2>/dev/null || echo '{"spaces":[]}' ;;
"do space.new") echo '{"space":"sp-new","tab":"tb-new"}' ;;
"do tab.new") echo '{"tab":"tb-new"}' ;;
*) echo '{"ok":true}' ;;
esac
`,
  );
  chmodSync(`${H}/.local/bin/herdr-app`, 0o755);
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => {
  for (const f of ["log", "ls.json", "commands", "commands.local"]) rmSync(`${WORK}/${f}`, { force: true });
  writeFileSync(LOG, "");
  writeFileSync(`${WORK}/ls.json`, JSON.stringify({ spaces: [{ id: "sp1", name: "api", tabs: [{ id: "tb1", name: "agent" }] }] }));
});

let out = "";
let err = "";
function run(...args: string[]) {
  const p = Bun.spawnSync(command("herdr", "herdr-commands", ...args), {
    env: { HOME: H, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin", COMMAND_PALETTE_COMMANDS: REG },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  out = p.stdout.toString();
  err = p.stderr.toString();
  return p.exitCode;
}

describe("herdr-commands list", () => {
  test("the registry's lines: fields, modes, comments and blank lines skipped, .local after", () => {
    writeFileSync(
      REG,
      ["# comment", "", "Plain\tdoes a thing", "Quick\tfast\trun-quick\tno-args", "Ask\tasks\tdo-it\t\tWorktree name|Branch name", "Both\tx\t\tno-args\tOne"].join("\n") + "\n",
    );
    writeFileSync(`${REG}.local`, "Mine\tlocal one\n");
    expect(run("list")).toBe(0);
    expect(JSON.parse(out)).toEqual([
      { name: "Plain", description: "does a thing", command: "Plain", mode: "args", questions: [] },
      { name: "Quick", description: "fast", command: "run-quick", mode: "no-args", questions: [] },
      { name: "Ask", description: "asks", command: "do-it", mode: "ask", questions: ["Worktree name", "Branch name"] },
      { name: "Both", description: "x", command: "Both", mode: "ask", questions: ["One"] },
      { name: "Mine", description: "local one", command: "Mine", mode: "args", questions: [] },
    ]);
  });
  test("no registry: an error naming where", () => {
    expect(run("list")).toBe(1);
    expect(err).toContain(`no registry at ${REG}`);
  });
  test("bad arguments are the usage", () => {
    expect(run("list", "x")).toBe(1);
    expect(err).toContain("usage:");
    expect(run()).toBe(1);
  });
});

describe("herdr-commands run", () => {
  const go = (...extra: string[]) => run("run", "--space", "sp1", "--folder", "/w/api", "--name", "Deploy", "--command", "deploy --fast", ...extra);
  const script = (cmd = "tab.new") => log().split("\n").find((l) => l.includes(`[${cmd}]`))!;
  /** The shell script the tab runs: the quoted last word of its `zsh -ic <script>`, unquoted by zsh. */
  const body = (cmd = "tab.new") => {
    const argv = JSON.parse(script(cmd).match(/\[--argv\] \[(.*)\] \[--focus\]/)![1]!) as string[];
    expect(argv.slice(0, 2)).toEqual(["zsh", "-c"]);
    expect(argv[2]!.startsWith("zsh -ic ")).toBe(true);
    return Bun.spawnSync(["zsh", "-c", `set -- ${argv[2]!.slice("zsh -ic ".length)}; print -rn -- "$1"`], { stdout: "pipe" }).stdout.toString();
  };

  test("a tab in the space, in the folder, named for the command, shown, running zsh -ic", () => {
    expect(go("--args", "prod -v")).toBe(0);
    expect(script()).toContain("[do] [tab.new] [--space] [sp1] [--name] [Deploy] [--folder] [/w/api] [--argv]");
    expect(body()).toContain("\ndeploy --fast prod -v\ncode=$?");
    expect(script()).toContain("[--focus] [true]");
    expect(log()).toContain("[space.select] [--id] [sp1]");
  });
  test("answers become quoted words, in order", () => {
    expect(go("--answer", "my tree", "--answer", "it's")).toBe(0);
    expect(body()).toContain("\ndeploy --fast my\\ tree it\\'s\ncode=$?");
  });
  test("no arguments at all: the line is the command alone", () => {
    expect(go("--args", "")).toBe(0);
    expect(body()).toContain("\ndeploy --fast\ncode=$?");
  });
  test("a tab already called that gets a number", () => {
    writeFileSync(`${WORK}/ls.json`, JSON.stringify({ spaces: [{ id: "sp1", name: "api", tabs: [{ id: "a", name: "Deploy" }, { id: "b", name: "Deploy 2" }] }] }));
    expect(go("--args", "")).toBe(0);
    expect(script()).toContain("[--name] [Deploy 3]");
  });
  test("--new-space opens a space for the command when none is open", () => {
    writeFileSync(`${WORK}/ls.json`, JSON.stringify({ spaces: [] }));
    expect(run("run", "--new-space", "--folder", "/w/home", "--name", "New dotfiles change", "--command", "start-dotfiles-change", "--answer", "my-fix")).toBe(0);
    expect(script("space.new")).toContain("[do] [space.new] [--name] [New dotfiles change] [--folder] [/w/home] [--tab] [New dotfiles change] [--argv]");
    expect(script("space.new")).toContain("[--focus] [true]");
    expect(body("space.new")).toContain("\nstart-dotfiles-change my-fix\ncode=$?");
    expect(log()).not.toContain("[tab.new]");
  });
  test("a space that's gone: an error, no id file left behind", () => {
    expect(run("run", "--space", "nope", "--folder", "/w", "--name", "x", "--command", "y", "--args", "")).toBe(1);
    expect(err).toContain("no Herdr space nope");
  });
  test("--args with --answer, bad target flags, a missing option or a repeated one is the usage", () => {
    expect(go("--args", "a", "--answer", "b")).toBe(1);
    expect(err).toContain("usage:");
    expect(run("run", "--space", "sp1", "--new-space", "--folder", "/w", "--name", "x", "--command", "y", "--args", "")).toBe(1);
    expect(run("run", "--space", "", "--new-space", "--folder", "/w", "--name", "x", "--command", "y", "--args", "")).toBe(1);
    expect(run("run", "--space", "", "--folder", "/w", "--name", "x", "--command", "y", "--args", "")).toBe(1);
    expect(run("run", "--folder", "/w", "--name", "x", "--command", "y", "--args", "")).toBe(1);
    expect(run("run", "--new-space", "--new-space", "--folder", "/w", "--name", "x", "--command", "y", "--args", "")).toBe(1);
    expect(run("run", "--space", "sp1", "--folder", "/w")).toBe(1);
    expect(go("--args", "a", "--args", "b")).toBe(1);
    expect(go("--bogus", "x")).toBe(1);
  });
});

describe("the script a command's tab runs", () => {
  /**
   * Runs it as the tab would, in an interactive zsh whose .zshrc (in $WORK/zdot)
   * aliases rm to a refusal, as a person's may; the tab's id is written after a
   * moment; stdin is `key`.
   */
  async function exec(line: string, key = "") {
    const dir = mkdtempSync(join(WORK, "id-"));
    const idFile = join(dir, "id");
    const zdot = join(WORK, "zdot");
    mkdirSync(zdot, { recursive: true });
    writeFileSync(join(zdot, ".zshrc"), `alias rm='print -r -- "use trash"; false'\n`);
    const proc = Bun.spawn(["zsh", "-ic", scriptFor(line, idFile)], {
      env: { HOME: H, ZDOTDIR: zdot, PATH: `${H}/.local/bin:/usr/bin:/bin` },
      stdin: Buffer.from(key),
      stdout: "pipe",
      stderr: "pipe",
    });
    await Bun.sleep(150);
    writeFileSync(idFile, "tb77\n");
    const code = await proc.exited;
    return { code, out: await new Response(proc.stdout).text(), dir };
  }
  test("it waits for the tab's id, then a success closes the tab and leaves nothing behind", async () => {
    const r = await exec("true");
    expect(r.code).toBe(0);
    expect(log()).toContain("herdr-app [do] [tab.close] [--id] [tb77] [--confirmed] [true]");
    expect(existsSync(r.dir)).toBe(false);
    expect(r.out).not.toContain("use trash");
  });
  test("a failure keeps the tab: it says the status, waits for a key, and exits with it", async () => {
    const r = await exec("sh -c 'exit 3'", "x");
    expect(r.code).toBe(3);
    expect(r.out).toContain("exited 3; press a key to close");
    expect(log()).not.toContain("tab.close");
  });
});
