// Tests #terminal (lib/terminal.ts) through the commands that hand the
// terminal to a program with it: Ctrl-C, sent to the whole process group as a
// terminal sends it, reaches the program, and the command waits for it to
// finish cleaning up, then exits with its status, instead of dying at once
// and leaving it running behind the prompt. The program is a fake that traps
// SIGINT and takes a second to clean up. Also what run returns when the
// program is missing or killed. The Ctrl-C cases need loadout 1.2.0 or later:
// before it, `loadout bun <file>` runs the file in a child process while
// loadout itself dies at the first Ctrl-C, whatever the command does.
// exec's cases run on a pseudo-terminal (script(1)): the program takes this
// process's place, with the terminal, the environment and the arguments it
// was given, and nothing of Bun's state that a fresh program wouldn't have.
// Run: loadout bun test tests/terminal.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command, IN_PROCESS, LOADOUT, REPO } from "./command-fixture.ts";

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

if (!IN_PROCESS) console.warn(`skipping the Ctrl-C cases and exec's parent case: ${LOADOUT} is older than 1.2.0 (set DOTFILES_TEST_LOADOUT to a newer one)`);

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

describe.skipIf(!IN_PROCESS)("Ctrl-C while a command's program has the terminal: the command exits after it, with 130", () => {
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

/** exec(argv) in loadout's Bun, after prelude; what it returned and printed on stderr. */
function execIt(argv: string[], prelude = "") {
  const code = `import { exec } from "#terminal";\n${prelude}\nprocess.exit(await exec(${JSON.stringify(argv)}));`;
  const p = Bun.spawnSync([LOADOUT, "bun", "-e", code], { cwd: REPO, env: { HOME: H, PATH: BIN }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, err: p.stderr.toString() };
}

describe("exec's failures", () => {
  test("not on PATH: 127, says so", () => {
    const r = execIt(["no-such-program"]);
    expect(r.code).toBe(127);
    expect(r.err).toContain("no-such-program: command not found");
  });
  test("execve fails: throws with errno's message", () => {
    writeFileSync(`${BIN}/not-a-program`, "\0\0\0\0");
    chmodSync(`${BIN}/not-a-program`, 0o755);
    const r = execIt(["not-a-program"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("not-a-program: Exec format error");
  });
});

// Says who its parent is, what it got, and in what state, then exits 7. On
// Linux also its ignored signals and stdio's file flags (in octal), from /proc.
fake(
  "probe",
  `echo "ppid=$PPID"
echo "args=$(printf '[%s]' "$@")"
echo "added=$ADDED"
[ -t 0 ] && [ -t 1 ] && [ -t 2 ] && echo "tty=yes"
echo "stty=$(stty -g)"
if [ -r /proc/self/status ]; then
  grep SigIgn /proc/self/status
  for fd in 0 1 2; do echo "fd$fd $(grep flags /proc/self/fdinfo/$fd)"; done
fi
exit 7`,
);

/**
 * exec(["probe", ...args]) on a pseudo-terminal (script(1), whose arguments
 * differ on macOS), from a shell that says its pid and the terminal's
 * settings first, then the status it gets back; prelude runs before the exec.
 * The lines printed, by key.
 */
async function execOnPty(args: string[], prelude = "") {
  // A file, not -e: loadout runs only `bun <file>` in its own process.
  const file = `${WORK}/exec-${Math.random().toString(36).slice(2)}.ts`;
  writeFileSync(
    file,
    `import { exec, run } from "${REPO}/lib/terminal.ts";
await run(["sh", "-c", "true"]);
process.env.ADDED = "set since the start";
${prelude}
console.log("before=printed");
process.exit(await exec(["probe", ...${JSON.stringify(args)}]));`,
  );
  // A size first: script's terminal has none without one around it.
  const cmd = `stty cols 80 rows 24; echo "shell=$$"; echo "stty=$(stty -g)"; "$LOADOUT" bun "$FILE"; echo "status=$?"`;
  const argv = process.platform === "darwin" ? ["script", "-q", "/dev/null", "sh", "-c", cmd] : ["script", "-qec", cmd, "/dev/null"];
  const p = Bun.spawn(argv, {
    cwd: REPO,
    env: { HOME: H, PATH: `${BIN}:${process.env.PATH}`, LOADOUT, FILE: file, TERM: "xterm-256color" },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = await new Response(p.stdout).text();
  await p.exited;
  const lines = out.split(/\r?\n/);
  const get = (key: string) => lines.filter((l) => l.startsWith(`${key}=`)).map((l) => l.slice(key.length + 1));
  const proc = (key: string) => lines.find((l) => l.startsWith(key))?.split(/\s+/).pop();
  return { out, get, proc, order: lines.map((l) => l.split("=")[0]) };
}

describe("exec: the program takes this process's place on the terminal", async () => {
  const r = await execOnPty(["two words", "x"]);
  test.skipIf(!IN_PROCESS)("its parent is the shell: no Bun process is left between them", () => {
    expect(r.get("ppid")[0]).toBe(r.get("shell")[0]!);
  });
  test("it gets the terminal, as it was", () => {
    expect(r.get("tty")).toEqual(["yes"]);
    const [before, after] = r.get("stty");
    expect(after).toBe(before!);
  });
  test("its arguments, spaces kept", () => expect(r.get("args")).toEqual(["[two words][x]"]));
  test("process.env as it is now", () => expect(r.get("added")).toEqual(["set since the start"]));
  test("what was printed before it comes first", () => {
    expect(r.order.indexOf("before")).toBeGreaterThan(-1);
    expect(r.order.indexOf("before")).toBeLessThan(r.order.indexOf("ppid"));
  });
  test("its exit status is the command's", () => expect(r.get("status")).toEqual(["7"]));
  test.skipIf(process.platform !== "linux")("SIGPIPE and SIGXFSZ, which Bun ignores, aren't ignored", () => {
    const ignored = BigInt(`0x${r.proc("SigIgn:")}`);
    expect((ignored >> 12n) & 1n).toBe(0n);
    expect((ignored >> 24n) & 1n).toBe(0n);
  });
});

test.skipIf(process.platform !== "linux")("exec: stdin left non-blocking is made blocking for the program", async () => {
  // O_NONBLOCK is 04000 on Linux; its fcntl's variadic int is read from a
  // register, as a fixed argument is. Set once process.stdout and
  // process.stderr exist: making a terminal's makes the terminal blocking.
  const prelude = `import { dlopen, FFIType } from "bun:ffi";
process.stdout;
process.stderr;
const { fcntl } = dlopen("libc.so.6", { fcntl: { args: [FFIType.i32, FFIType.i32, FFIType.i32], returns: FFIType.i32 } }).symbols;
fcntl(0, 4, fcntl(0, 3, 0) | 0o4000);
console.log(\`nonblocking=\${(fcntl(0, 3, 0) & 0o4000) !== 0}\`);`;
  const r = await execOnPty([], prelude);
  expect(r.get("nonblocking")).toEqual(["true"]);
  const flags = parseInt(r.proc("fd0")!, 8);
  expect(flags & 0o4000).toBe(0);
});

test("exec: what process.stdout still holds for a full pipe is written first", () => {
  // A megabyte the pipe's reader takes only after a second: Bun holds the
  // rest of the write meanwhile.
  const file = `${WORK}/exec-flush.ts`;
  writeFileSync(
    file,
    `import { exec } from "${REPO}/lib/terminal.ts";
process.stdout.write("a".repeat(1_000_000) + "\\n");
process.exit(await exec(["sh", "-c", "echo END"]));`,
  );
  const p = Bun.spawnSync(["sh", "-c", `"$LOADOUT" bun "$FILE" | { sleep 1; wc -c; }`], {
    env: { HOME: H, PATH: `${BIN}:${process.env.PATH}`, LOADOUT, FILE: file },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(Number(p.stdout.toString().trim())).toBe(1_000_001 + "END\n".length);
});
