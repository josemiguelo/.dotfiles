// Tests bench-session-open (loadouts/bench/.loadout/bin/bench-session-open.ts),
// the palette's session launcher, with a fake bench named by BENCH_BIN: what
// its probe makes of bench's answers, and how it opens a session.
// Run: loadout bun test tests/bench-session-open.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "bench-session-open-")));
const BENCH = `${WORK}/fake-bench`;
const LOG = `${WORK}/log`;

beforeAll(() => {
  writeFileSync(
    BENCH,
    `#!/usr/bin/env bash
printf '[%s]' "$@" >> "${LOG}"
cat "${WORK}/stdout" 2>/dev/null
cat "${WORK}/stderr" >&2 2>/dev/null
[[ "$2" == open ]] && cat
exit "$(cat "${WORK}/code")"
`,
  );
  chmodSync(BENCH, 0o755);
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => rmSync(LOG, { force: true }));

const log = () => (existsSync(LOG) ? readFileSync(LOG, "utf8") : "");
/** What the fake prints and exits with. */
const answers = (stdout: unknown, code = 0, stderr = "") => {
  writeFileSync(`${WORK}/stdout`, typeof stdout === "string" ? stdout : JSON.stringify(stdout));
  writeFileSync(`${WORK}/stderr`, stderr);
  writeFileSync(`${WORK}/code`, String(code));
};
function run(args: string[], bench = BENCH) {
  const p = Bun.spawnSync(command("bench", "bench-session-open", ...args), {
    env: { HOME: WORK, PATH: "/usr/bin:/bin", BENCH_BIN: bench },
    stdin: Buffer.from("typed"),
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}
const failed = (code: string, message: string) => ({ ok: false, error: { code, message } });

describe("--probe", () => {
  const probe = (bench?: string) => run(["--probe", "hq", "search"], bench);
  test("a saved session: 0 and its agent, or 'saved' without one", () => {
    answers({ ok: true, data: { session: { agent: { active: "codex", runs: {} } } } });
    expect(probe()).toEqual({ code: 0, out: "codex\n", err: "" });
    expect(log()).toBe("[session][inspect][hq/search][--json]");
    answers({ ok: true, data: { session: { agent: { active: null, runs: {} } } } });
    expect(probe()).toEqual({ code: 0, out: "saved\n", err: "" });
  });
  test("no such session: 1, silent", () => {
    answers(failed("SESSION_NOT_FOUND", "There is no session."), 1);
    expect(probe()).toEqual({ code: 1, out: "", err: "" });
  });
  test("any other answer: 2 and why, also when bench exits 1", () => {
    for (const [error, code] of [["STATE_ERROR", 1], ["USAGE_ERROR", 2]] as const) {
      answers(failed(error, `a ${error}`), code);
      expect(probe()).toEqual({ code: 2, out: "", err: `bench-session-open: a ${error}\n` });
    }
    answers("oops", 1);
    expect(probe()).toMatchObject({ code: 2, out: "", err: expect.stringContaining("oops") });
    answers("", 1, "it broke");
    expect(probe()).toEqual({ code: 2, out: "", err: "bench-session-open: it broke\n" });
    answers("null");
    expect(probe().code).toBe(2);
  });
  test("no bench: 2", () => {
    expect(probe("no-such-bench")).toEqual({ code: 2, out: "", err: "bench-session-open: no-such-bench: command not found\n" });
  });
});

describe("open", () => {
  test("bench opens the topic in the home, on this terminal", () => {
    answers("opened ", 0, "a warning");
    expect(run(["hq", "search"])).toEqual({ code: 0, out: "opened typed", err: "a warning" });
    expect(log()).toBe("[session][open][search][--home][hq]");
  });
  test("with an agent, and bench's exit code", () => {
    answers("", 7);
    expect(run(["hq", "search", "--agent", "claude"]).code).toBe(7);
    expect(log()).toBe("[session][open][search][--home][hq][--agent][claude]");
  });
  test("no bench: 2", () => expect(run(["hq", "search"], "no-such-bench").code).toBe(2));
});

test("bad arguments are the usage, bench not run", () => {
  for (const args of [[], ["hq"], ["hq", "-x"], ["--bogus", "hq"], ["hq", "a", "b"], ["hq", "a", "--agent"], ["hq", "a", "--agent", ""], ["--probe", "hq"], ["--probe", "hq", "a", "b"]]) {
    const r = run(args);
    expect(r.code).toBe(2);
    expect(r.err).toContain("usage:");
  }
  expect(log()).toBe("");
});
