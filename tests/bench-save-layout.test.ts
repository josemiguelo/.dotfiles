// Tests bench-save-layout (loadouts/bench/.loadout/bin/bench-save-layout.ts),
// the palette's "Save session layout", with a fake bench named by BENCH_BIN:
// the plan it reads the space's folder from, what it writes there, and the
// files it leaves alone.
// Run: loadout bun test tests/bench-save-layout.test.ts
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "bench-save-layout-")));
const BENCH = `${WORK}/fake-bench`;
const LOG = `${WORK}/log`;
const SPACE = `${WORK}/my space`;
const OUT = `${SPACE}/.bench.toml`;

// The plan prints what plan() left and exits with its code; the write says so
// on stderr and exits with write-code.
beforeAll(() => {
  writeFileSync(
    BENCH,
    `#!/usr/bin/env bash
printf '[%s]' "$@" >> "${LOG}"
echo >> "${LOG}"
if [[ " $* " == *" --plan "* ]]; then
  cat "${WORK}/plan"
  cat "${WORK}/plan-err" >&2
  exit "$(cat "${WORK}/plan-code")"
fi
echo "bench wrote" >&2
exit "$(cat "${WORK}/write-code")"
`,
  );
  chmodSync(BENCH, 0o755);
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => {
  rmSync(LOG, { force: true });
  rmSync(SPACE, { recursive: true, force: true });
  mkdirSync(SPACE);
  plan({ ok: true, data: { space: { id: "s1", name: "app", cwd: SPACE } } });
  writeFileSync(`${WORK}/write-code`, "0");
});

const calls = () => (existsSync(LOG) ? readFileSync(LOG, "utf8").trimEnd().split("\n") : []);
/** What the fake's plan prints and exits with. */
function plan(answer: unknown, code = 0, stderr = "") {
  writeFileSync(`${WORK}/plan`, typeof answer === "string" ? answer : JSON.stringify(answer));
  writeFileSync(`${WORK}/plan-err`, stderr);
  writeFileSync(`${WORK}/plan-code`, String(code));
}
function run(args: string[] = [], bench = BENCH) {
  const p = Bun.spawnSync(command("bench", "bench-save-layout", ...args), {
    env: { HOME: WORK, PATH: "/usr/bin:/bin", BENCH_BIN: bench },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}
const PLAN = "[session][save-layout][--exclude-self][--plan][--json]";
const WRITE = `[session][save-layout][--exclude-self][--out][${OUT}][--force]`;

test("the space's folder from the plan, then its .bench.toml written", () => {
  expect(run()).toEqual({ code: 0, out: `Saved layout to ${OUT}\n`, err: "bench wrote\n" });
  expect(calls()).toEqual([PLAN, WRITE]);
});
test("--no-commands goes to both", () => {
  expect(run(["--no-commands"]).code).toBe(0);
  expect(calls()).toEqual([`${PLAN}[--no-commands]`, `${WRITE}[--no-commands]`]);
});
test("a file with only a layout is replaced", () => {
  writeFileSync(OUT, '# mine\n[layout]\n[[layout.tabs]]\nname = "agent"\n');
  expect(run().code).toBe(0);
  expect(calls()).toEqual([PLAN, WRITE]);
});
test("a file with more than a layout, or that isn't TOML, is left alone", () => {
  for (const [text, why] of [
    ['[[hooks.pre_remove]]\nname = "check"\nargv = ["check"]\n', "also has hooks,"],
    ['[layout]\n[[layout.tabs]]\nname = "a"\n[home]\ndefault_agent = "agy"\n', "also has home,"],
    ["not toml", "can't be read as TOML"],
  ] as const) {
    rmSync(LOG, { force: true });
    writeFileSync(OUT, text);
    const r = run();
    expect(r).toMatchObject({ code: 2, out: "", err: expect.stringContaining(`${OUT} ${why}`) });
    expect(calls()).toEqual([PLAN]);
    expect(readFileSync(OUT, "utf8")).toBe(text);
  }
});
test("a space without a folder: an error, nothing written", () => {
  for (const space of [{ cwd: null }, { cwd: "" }, {}, undefined]) {
    rmSync(LOG, { force: true });
    plan({ ok: true, data: { space } });
    expect(run()).toEqual({ code: 2, out: "", err: "bench-save-layout: current space has no directory to save .bench.toml into\n" });
    expect(calls()).toEqual([PLAN]);
  }
});
test("a plan that fails: why, nothing written", () => {
  for (const [answer, stderr, why] of [
    [{ ok: false, error: { code: "MUX_ERROR", message: "no window" } }, "", "no window"],
    ["", "it broke", "it broke"],
    ["oops", "", "oops"],
    ["null", "", "null"],
  ] as const) {
    rmSync(LOG, { force: true });
    plan(answer, 1, stderr);
    expect(run()).toMatchObject({ code: 2, out: "", err: expect.stringContaining(why) });
    expect(calls()).toEqual([PLAN]);
  }
});
test("a write that fails: bench's exit code and message, no 'Saved'", () => {
  writeFileSync(`${WORK}/write-code`, "7");
  expect(run()).toEqual({ code: 7, out: "", err: "bench wrote\n" });
});
test("no bench: 2", () => {
  expect(run([], "no-such-bench")).toEqual({ code: 2, out: "", err: "bench-save-layout: no-such-bench: command not found\n" });
});
test("bad arguments are the usage, bench not run", () => {
  for (const args of [["x"], ["--force"], [""], ["--no-commands", "x"], ["--no-commands", "--no-commands"]]) {
    expect(run(args)).toMatchObject({ code: 2, err: expect.stringContaining("usage:") });
  }
  expect(calls()).toEqual([]);
});
