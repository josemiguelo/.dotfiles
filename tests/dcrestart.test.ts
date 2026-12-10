// Tests dcrestart (loadouts/docker/.loadout/bin/dcrestart.ts): stop, up -d,
// then logs -f, each with the service given (every service without one), on
// docker-compose where it's installed, else docker compose; a failing step
// ends it with that step's exit status; each step has the terminal. The
// compose commands are fakes that log their arguments, in a throwaway $HOME.
// Run: loadout bun test tests/dcrestart.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "dcrestart-test-")));
const H = `${WORK}/home`;
const LOG = `${WORK}/calls.log`;
// Two PATHs: one with docker-compose and docker, one with docker only.
const BOTH = `${WORK}/both`;
const DOCKER = `${WORK}/docker`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

for (const dir of [H, BOTH, DOCKER]) mkdirSync(dir);
const fake = (dir: string, name: string, body: string) => {
  writeFileSync(`${dir}/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(`${dir}/${name}`, 0o755);
};
// Each logs its arguments and whether its stdout is a terminal; the step named
// in $FAIL_STEP exits 3.
const body = (name: string) =>
  `[ -t 1 ] && t=tty || t=pipe; echo "${name} $* ($t)" >> "$LOG"; case " $* " in *" $FAIL_STEP "*) exit 3 ;; esac; exit 0`;
fake(BOTH, "docker-compose", body("docker-compose"));
fake(BOTH, "docker", body("docker"));
fake(DOCKER, "docker", body("docker"));
for (const dir of [BOTH, DOCKER]) symlinkSync("/bin/sh", `${dir}/sh`);

const calls = () => (existsSync(LOG) ? readFileSync(LOG, "utf8") : "");

function run(path: string, args: string[] = [], extra: Record<string, string> = {}) {
  writeFileSync(LOG, "");
  const p = Bun.spawnSync(command("docker", "dcrestart", ...args), {
    env: { HOME: H, PATH: path, LOG, ...extra },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, err: p.stderr.toString() };
}

describe("which compose", () => {
  test("docker-compose installed: stop, up -d, logs -f on it, the service given", () => {
    expect(run(BOTH, ["web"]).code).toBe(0);
    expect(calls()).toBe("docker-compose stop web (pipe)\ndocker-compose up -d web (pipe)\ndocker-compose logs -f web (pipe)\n");
  });
  test("no docker-compose: docker compose", () => {
    expect(run(DOCKER, ["web"]).code).toBe(0);
    expect(calls()).toBe("docker compose stop web (pipe)\ndocker compose up -d web (pipe)\ndocker compose logs -f web (pipe)\n");
  });
  test("no service: every service", () => {
    run(BOTH);
    expect(calls()).toBe("docker-compose stop (pipe)\ndocker-compose up -d (pipe)\ndocker-compose logs -f (pipe)\n");
  });
});

describe("a failing step", () => {
  test("stop fails: nothing after it, its exit status, no stack dump", () => {
    const r = run(BOTH, ["web"], { FAIL_STEP: "stop" });
    expect(r.code).toBe(3);
    expect(calls()).toBe("docker-compose stop web (pipe)\n");
    expect(r.err).toBe("");
  });
  test("up fails: no logs, its exit status", () => {
    expect(run(DOCKER, ["web"], { FAIL_STEP: "up" }).code).toBe(3);
    expect(calls()).toBe("docker compose stop web (pipe)\ndocker compose up -d web (pipe)\n");
  });
  test("logs fails: its exit status", () => {
    expect(run(BOTH, ["web"], { FAIL_STEP: "logs" }).code).toBe(3);
  });
});

test("on a terminal: every step's stdout is the terminal, not a pipe", () => {
  writeFileSync(LOG, "");
  const cmd = `exec ${command("docker", "dcrestart", "web").join(" ")}`;
  const argv = process.platform === "darwin" ? ["script", "-q", "/dev/null", "sh", "-c", cmd] : ["script", "-qec", cmd, "/dev/null"];
  const p = Bun.spawnSync(argv, { env: { HOME: H, PATH: `${BOTH}:/usr/bin:/bin`, LOG }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  expect(p.exitCode).toBe(0);
  expect(calls()).toBe("docker-compose stop web (tty)\ndocker-compose up -d web (tty)\ndocker-compose logs -f web (tty)\n");
});
