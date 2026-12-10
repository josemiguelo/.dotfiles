// Tests omarchy-theme-mode-toggle (loadouts/hypr/.loadout/bin): the theme of
// the other mode from theme-mode.conf, or the one named, set through
// omarchy-theme-set; what it refuses. omarchy-theme-color and
// omarchy-theme-set are fakes (the mode from $FAKE_MODE; the set logged), in
// a throwaway $HOME.
// Run: loadout bun test tests/omarchy-theme-mode-toggle.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "omarchy-theme-mode-toggle-test-")));
const H = `${WORK}/home`;
const CONF = `${H}/.config/omarchy/theme-mode.conf`;
const LOG = `${WORK}/set.log`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

mkdirSync(H);
mkdirSync(`${WORK}/bin`);
const fake = (name: string, body: string) => {
  writeFileSync(`${WORK}/bin/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(`${WORK}/bin/${name}`, 0o755);
};
fake("omarchy-theme-color", '[ "$1" = mode ] && echo "$FAKE_MODE"');
fake("omarchy-theme-set", `echo "$*" > "${LOG}"; exit "\${FAKE_SET_STATUS:-0}"`);

/** theme-mode.conf holding text; none for undefined. */
function conf(text: string | undefined) {
  rmSync(CONF, { force: true });
  if (text === undefined) return;
  mkdirSync(join(CONF, ".."), { recursive: true });
  writeFileSync(CONF, text);
}
const PAIR = "# comment\ndark=tokyo-night\nlight=old\nlight=catppuccin-latte\n";

function toggle(args: string[] = [], extra: Record<string, string> = {}) {
  rmSync(LOG, { force: true });
  const p = Bun.spawnSync(command("hypr", "omarchy-theme-mode-toggle", ...args), {
    env: { HOME: H, PATH: `${WORK}/bin:/usr/bin:/bin`, FAKE_MODE: "dark", ...extra },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, err: p.stderr.toString(), set: existsSync(LOG) ? readFileSync(LOG, "utf8").trim() : undefined };
}

describe("omarchy-theme-mode-toggle", () => {
  test("no theme-mode.conf: says who writes it, exit 1", () => {
    conf(undefined);
    const r = toggle();
    expect(r.code).toBe(1);
    expect(r.err).toContain("omarchy-theme-mode writes it");
    expect(r.set).toBeUndefined();
  });

  test("dark now: the light theme, the last line naming it winning", () => {
    conf(PAIR);
    expect(toggle([], { FAKE_MODE: "dark" })).toMatchObject({ code: 0, set: "catppuccin-latte" });
  });
  test("light now: the dark theme", () => {
    conf(PAIR);
    expect(toggle([], { FAKE_MODE: "light" })).toMatchObject({ code: 0, set: "tokyo-night" });
  });
  test("the mode named wins", () => {
    conf(PAIR);
    expect(toggle(["dark"], { FAKE_MODE: "dark" })).toMatchObject({ code: 0, set: "tokyo-night" });
  });
  test("omarchy-theme-set's status is its", () => {
    conf(PAIR);
    expect(toggle(["light"], { FAKE_SET_STATUS: "3" })).toMatchObject({ code: 3, set: "catppuccin-latte" });
  });
  test("anything else: usage, exit 2", () => {
    conf(PAIR);
    const r = toggle(["blue"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("usage:");
    expect(r.set).toBeUndefined();
  });
  test("a mode the file doesn't name: exit 1", () => {
    conf("dark=tokyo-night\n");
    const r = toggle(["light"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("names no light theme");
  });
});
