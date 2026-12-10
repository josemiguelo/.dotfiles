// Tests #terminal (lib/terminal.ts) through the commands that hand the
// terminal to a program with it: Ctrl-C, sent to the whole process group as a
// terminal sends it, reaches the program, and the command waits for it to
// finish cleaning up, then exits with its status, instead of dying at once
// and leaving it running behind the prompt. The program is a fake that traps
// SIGINT and takes a second to clean up. Also what run returns when the
// program is missing or killed. The Ctrl-C cases need loadout 1.2.0 or later:
// before it, `loadout bun <file>` runs the file in a child process while
// loadout itself dies at the first Ctrl-C, whatever the command does.
// Run: loadout bun test tests/terminal.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command, LOADOUT, REPO } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "terminal-test-")));
const H = `${WORK}/home`;
const BIN = `${WORK}/bin`;
const LOG = `${WORK}/log`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

mkdirSync(H);
mkdirSync(BIN);
const fake = (name: string, body: string) => {
  writeFileSync(`${BIN}/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(`${BIN}/${name}`, 0o755);
};
for (const tool of ["sh", "sleep", "cat"]) symlinkSync(Bun.which(tool)!, `${BIN}/${tool}`);
// The program: says it started, then on SIGINT takes a second to clean up,
// says so, and exits 130.
const slowToStop = `trap 'sleep 1; echo cleaned >> "$LOG"; exit 130' INT
echo started >> "$LOG"
while :; do sleep 0.1; done`;
fake("editor", slowToStop);
fake("docker-compose", `case "$1" in logs) ;; *) exit 0 ;; esac\n${slowToStop}`);
fake("workmux", slowToStop);
fake("fzf", "echo picked.txt");
fake("bat", "exit 0");

/** Whether LOADOUT runs `loadout bun <file>` in its own process: 1.2.0 and later. */
const inProcess = (() => {
  // Without bun test's BUN_BE_BUN, with which loadout would answer as bun.
  const out = Bun.spawnSync([LOADOUT, "--version"], { env: { HOME: H, PATH: BIN }, stdout: "pipe", stderr: "ignore" }).stdout.toString();
  const m = out.match(/^loadout version (\d+)\.(\d+)\.\d+/);
  if (!m) throw new Error(`${LOADOUT} --version: no version in ${JSON.stringify(out)}`);
  return Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= 2);
})();
if (!inProcess) console.warn(`skipping the Ctrl-C cases: ${LOADOUT} is older than 1.2.0 (set DOTFILES_TEST_LOADOUT to a newer one)`);

const log = () => (existsSync(LOG) ? readFileSync(LOG, "utf8") : "");

/**
 * argv in a process group of its own; once the program logs that it started,
 * SIGINT to the whole group. Its exit code (null when a signal ended it) and
 * the log as it was the moment it exited.
 */
async function interrupt(argv: string[], env: Record<string, string> = {}) {
  writeFileSync(LOG, "");
  const p = spawn(argv[0]!, argv.slice(1), {
    detached: true,
    stdio: "ignore",
    env: { HOME: H, PATH: BIN, LOG, EDITOR: "editor", ...env },
  });
  const exited = new Promise<{ code: number | null; logAtExit: string }>((resolve) =>
    p.on("exit", (code) => resolve({ code, logAtExit: log() })),
  );
  for (let i = 0; i < 100 && !log().includes("started"); i++) await Bun.sleep(50);
  expect(log()).toContain("started");
  process.kill(-p.pid!, "SIGINT");
  return exited;
}

describe.skipIf(!inProcess)("Ctrl-C while a command's program has the terminal: the command exits after it, with 130", () => {
  test("eff, the editor", async () => {
    const r = await interrupt(command("fzf", "eff"));
    expect(r.logAtExit).toBe("started\ncleaned\n");
    expect(r.code).toBe(130);
  });
  test("dcrestart, logs -f", async () => {
    const r = await interrupt(command("docker", "dcrestart", "web"));
    expect(r.logAtExit).toBe("started\ncleaned\n");
    expect(r.code).toBe(130);
  });
  test("workmux-run open, workmux", async () => {
    const r = await interrupt(command("workmux", "workmux-run", "open", "wt"), { TMUX: "fake" });
    expect(r.logAtExit).toBe("started\ncleaned\n");
    expect(r.code).toBe(130);
  });
});

/** run(argv) in loadout's Bun; what it returned and printed on stderr. */
function runIt(argv: string[]) {
  const code = `import { run } from "#terminal";\nprocess.exit(await run(${JSON.stringify(argv)}));`;
  const p = Bun.spawnSync([LOADOUT, "bun", "-e", code], { cwd: REPO, env: { HOME: H, PATH: BIN }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, err: p.stderr.toString() };
}

describe("run's status", () => {
  test("the program's exit code", () => expect(runIt(["sh", "-c", "exit 7"]).code).toBe(7));
  test("killed by a signal: 128 + its number", () => expect(runIt(["sh", "-c", "kill -TERM $$"]).code).toBe(143));
  test("not on PATH: 127, says so", () => {
    const r = runIt(["no-such-program"]);
    expect(r.code).toBe(127);
    expect(r.err).toContain("no-such-program: command not found");
  });
});
