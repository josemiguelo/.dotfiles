// Tests herdr-commands (loadouts/herdr/.loadout/bin/herdr-commands.ts), the
// command palette's registry for the Herdr app's `commands` mod: how it reads
// the registry, whether a `steps` command's prompt is skipped, and the tab a
// command runs in, including the script that tab runs, executed here for real
// against a fake `herdr-app`.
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
  // launch, a session launcher: --agent-of known prints its agent, new has none, anything else is a state it can't read.
  writeFileSync(
    `${H}/.local/bin/launch`,
    `#!/usr/bin/env bash
printf 'launch' >> "${LOG}"; printf ' [%s]' "$@" >> "${LOG}"; echo >> "${LOG}"
case "$2" in known) echo claude ;; new) exit 1 ;; *) echo "launch: invalid session state" >&2; exit 2 ;; esac
`,
  );
  chmodSync(`${H}/.local/bin/launch`, 0o755);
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

/** A session launcher's steps. */
const SPEC = {
  prompts: [{ id: "name", ask: "Session name" }, { id: "agent", choose: "Agent", from: ["agy", "claude", "codex"], skipIf: ["--agent-of", "$name"] }],
  args: [{ flag: "-a", value: "$agent" }, "--", "$name"],
};
const STEPS = JSON.stringify(SPEC);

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
  test("a steps line has its prompts and args, beside the others", () => {
    writeFileSync(REG, `Launch\topens\tlaunch\tsteps\t${STEPS}\n`);
    writeFileSync(`${REG}.local`, "Ask\tasks\tdo-it\t\tWorktree name|Branch name\n");
    expect(run("list")).toBe(0);
    expect(JSON.parse(out)).toEqual([
      { name: "Launch", description: "opens", command: "launch", mode: "steps", ...SPEC },
      { name: "Ask", description: "asks", command: "do-it", mode: "ask", questions: ["Worktree name", "Branch name"] },
    ]);
  });
  test("a malformed steps line: an error naming its file and line", () => {
    writeFileSync(REG, "Plain\tdoes a thing\n");
    writeFileSync(`${REG}.local`, "Launch\topens\tlaunch\tsteps\tSession name\n");
    expect(run("list")).toBe(1);
    expect(err).toContain(`${REG}.local:1: steps`);
    expect(out).toBe("");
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

describe("herdr-commands probe", () => {
  const probe = (name: string, { command = "launch", step = "1", steps = STEPS } = {}) =>
    run("probe", "--command", command, "--steps", steps, "--step", step, "--answers", JSON.stringify({ name }));
  test("exit 0 skips the prompt, with what the command printed", () => {
    expect(probe("known")).toBe(0);
    expect(JSON.parse(out)).toEqual({ skip: true, reason: "claude" });
    expect(log()).toBe("launch [--agent-of] [known]");
  });
  test("exit 1 asks it", () => {
    expect(probe("new")).toBe(0);
    expect(JSON.parse(out)).toEqual({ skip: false });
  });
  test("a prompt without skipIf is asked, nothing run", () => {
    expect(probe("known", { step: "0" })).toBe(0);
    expect(JSON.parse(out)).toEqual({ skip: false });
    expect(log()).toBe("");
  });
  test("any other exit: the command's own error; the answer reaches it as one word, no shell", () => {
    expect(probe("a b; $(touch x)")).toBe(1);
    expect(err).toBe("herdr-commands: launch: invalid session state\n");
    expect(out).toBe("");
    expect(log()).toBe("launch [--agent-of] [a b; $(touch x)]");
  });
  test("a missing command, or a command line: an error", () => {
    expect(probe("new", { command: "no-such-launcher" })).toBe(1);
    expect(err).toContain("no-such-launcher: command not found");
    expect(probe("new", { command: "launch --fast" })).toBe(1);
    expect(err).toContain("one program's name");
  });
  test("a step there isn't, a bad spec, bad answers, missing or repeated options: errors", () => {
    for (const step of ["2", "-1", "x", ""]) {
      expect(probe("new", { step })).toBe(1);
      expect(err).toContain("--step: no prompt");
    }
    expect(probe("new", { steps: "{" })).toBe(1);
    expect(err).toContain("--steps: not JSON");
    expect(run("probe", "--command", "launch", "--steps", STEPS, "--step", "1", "--answers", "{}")).toBe(1);
    expect(err).toContain("none for 'name'");
    expect(run("probe", "--command", "launch", "--steps", STEPS, "--step", "1")).toBe(1);
    expect(err).toContain("usage:");
    expect(run("probe", "--command", "launch", "--command", "launch", "--steps", STEPS, "--step", "1", "--answers", "{}")).toBe(1);
    expect(err).toContain("usage:");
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
  const steps = (answers: unknown, ...extra: string[]) => go("--steps", STEPS, "--answers", JSON.stringify(answers), ...extra);
  test("steps: a new session's flag and agent, then its name; a skipped agent leaves the name alone", () => {
    expect(steps({ name: "my-fix", agent: "codex" })).toBe(0);
    expect(body()).toContain("\ndeploy --fast -a codex -- my-fix\ncode=$?");
    writeFileSync(LOG, "");
    expect(steps({ name: "my-fix" })).toBe(0);
    expect(body()).toContain("\ndeploy --fast -- my-fix\ncode=$?");
  });
  test("steps: a name that looks like an option, or needs quoting, stays the name", () => {
    expect(steps({ name: "--list", agent: "agy" })).toBe(0);
    expect(body()).toContain("\ndeploy --fast -a agy -- --list\ncode=$?");
    writeFileSync(LOG, "");
    expect(steps({ name: "it's; rm" })).toBe(0);
    expect(body()).toContain("\ndeploy --fast -- it\\'s\\;\\ rm\ncode=$?");
  });
  test("steps: missing, blank or unknown answers, or no such choice: an error, no tab", () => {
    for (const [answers, error] of [[{}, "none for 'name'"], [{ name: " " }, "blank"], [{ name: "a", agent: "other" }, "'other' isn't one of agent's"], [{ name: "a", x: "y" }, "no prompt 'x'"]] as const) {
      expect(steps(answers)).toBe(1);
      expect(err).toContain(error);
    }
    expect(go("--steps", "{", "--answers", "{}")).toBe(1);
    expect(err).toContain("--steps: not JSON");
    expect(log()).toBe("");
  });
  test("steps with --args or --answer, or one of --steps and --answers alone, is the usage", () => {
    for (const bad of [() => steps({ name: "a" }, "--args", ""), () => steps({ name: "a" }, "--answer", "b"), () => go("--steps", STEPS), () => go("--answers", "{}")]) {
      expect(bad()).toBe(1);
      expect(err).toContain("usage:");
    }
  });
  test("a tab already called that gets a number", () => {
    writeFileSync(`${WORK}/ls.json`, JSON.stringify({ spaces: [{ id: "sp1", name: "api", tabs: [{ id: "a", name: "Deploy" }, { id: "b", name: "Deploy 2" }] }] }));
    expect(go("--args", "")).toBe(0);
    expect(script()).toContain("[--name] [Deploy 3]");
  });
  test("--new-space opens a space for the command when none is open", () => {
    writeFileSync(`${WORK}/ls.json`, JSON.stringify({ spaces: [] }));
    expect(run("run", "--new-space", "--folder", "/w/home", "--name", "New dotfiles change", "--command", "bench-session-open", "--answer", "loadout-hq", "--answer", "my-fix")).toBe(0);
    expect(script("space.new")).toContain("[do] [space.new] [--name] [New dotfiles change] [--folder] [/w/home] [--tab] [New dotfiles change] [--argv]");
    expect(script("space.new")).toContain("[--focus] [true]");
    expect(body("space.new")).toContain("\nbench-session-open loadout-hq my-fix\ncode=$?");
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
