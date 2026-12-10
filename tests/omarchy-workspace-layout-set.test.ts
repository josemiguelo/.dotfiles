// Tests omarchy-workspace-layout-set (loadouts/omarchy/.loadout/bin): the
// steps of Omarchy's layout cycle it takes, forward or back, to reach the
// layout asked for. The Omarchy commands are fakes over a state file: the
// current layout, and the toggle moving it along dwindle → scrolling →
// floating → dwindle (master steps to dwindle), each call logged.
// Run: loadout bun test tests/omarchy-workspace-layout-set.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "omarchy-workspace-layout-set-test-")));
const H = `${WORK}/home`;
const STATE = `${WORK}/layout`;
const LOG = `${WORK}/toggle.log`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

mkdirSync(H);
mkdirSync(`${WORK}/bin`);
const fake = (name: string, body: string) => {
  writeFileSync(`${WORK}/bin/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(`${WORK}/bin/${name}`, 0o755);
};
fake("omarchy-hyprland-workspace-layout-current", `cat "${STATE}"`);
fake(
  "omarchy-hyprland-workspace-layout-toggle",
  `echo "toggle\${1:+ $1}" >> "${LOG}"
[ -z "$FAKE_STUCK" ] || exit 0
case "$(cat "${STATE}")>$1" in
dwindle\\>back) n=floating ;; floating\\>back) n=scrolling ;; scrolling\\>back) n=dwindle ;;
dwindle\\>) n=scrolling ;; scrolling\\>) n=floating ;; *) n=dwindle ;;
esac
echo "$n" > "${STATE}"`,
);

function set(from: string, args: string[], extra: Record<string, string> = {}) {
  writeFileSync(STATE, `${from}\n`);
  writeFileSync(LOG, "");
  const p = Bun.spawnSync(command("omarchy", "omarchy-workspace-layout-set", ...args), {
    env: { HOME: H, PATH: `${WORK}/bin:/usr/bin:/bin`, ...extra },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, err: p.stderr.toString(), now: readFileSync(STATE, "utf8").trim(), steps: readFileSync(LOG, "utf8").trim() };
}

describe("omarchy-workspace-layout-set", () => {
  test("already there: left alone", () => expect(set("scrolling", ["scrolling"])).toMatchObject({ code: 0, steps: "" }));
  test("one step forward", () => expect(set("dwindle", ["scrolling"])).toMatchObject({ code: 0, now: "scrolling", steps: "toggle" }));
  test("one step back", () => expect(set("dwindle", ["floating"])).toMatchObject({ code: 0, now: "floating", steps: "toggle back" }));
  test("tiling is dwindle", () => expect(set("scrolling", ["tiling"])).toMatchObject({ code: 0, now: "dwindle", steps: "toggle back" }));
  test("from outside the cycle (master): forward into it, then on", () =>
    expect(set("master", ["floating"])).toMatchObject({ code: 0, now: "floating", steps: "toggle\ntoggle back" }));
  test("still not there after three steps: says so, exit 1", () => {
    const r = set("dwindle", ["scrolling"], { FAKE_STUCK: "1" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("isn't scrolling after the toggle");
  });
  test("anything else: usage, exit 2", () => {
    const r = set("dwindle", ["master"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("usage:");
  });
});
