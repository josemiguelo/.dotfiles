// Tests open (loadouts/zsh/.loadout/bin, Linux only): xdg-open gets the
// arguments, detached (open returns before it's done), and without xdg-open
// open says so. xdg-open is a fake that logs its arguments after a moment.
// Run: loadout bun test tests/open.test.ts
import { afterAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "open-test-")));
const H = `${WORK}/home`;
const LOG = `${WORK}/xdg-open.log`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

mkdirSync(H);
mkdirSync(`${WORK}/bin`);
// A PATH with sh alone, which loadout needs, and no xdg-open.
mkdirSync(`${WORK}/sh-only`);
symlinkSync("/bin/sh", `${WORK}/sh-only/sh`);
writeFileSync(`${WORK}/bin/xdg-open`, `#!/bin/sh\nsleep 1\nprintf '%s|' "$@" > "${LOG}"\n`);
chmodSync(`${WORK}/bin/xdg-open`, 0o755);

const open = (args: string[], path: string) =>
  Bun.spawnSync(command("zsh", "open", ...args), { env: { HOME: H, PATH: path }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });

test("xdg-open gets the arguments, detached: open returns before it's done", async () => {
  const p = open(["a file.pdf", "https://example.com"], `${WORK}/bin:/usr/bin:/bin`);
  expect(p.exitCode).toBe(0);
  expect(p.stdout.toString() + p.stderr.toString()).toBe("");
  expect(existsSync(LOG)).toBe(false);
  for (let i = 0; i < 40 && !existsSync(LOG); i++) await Bun.sleep(100);
  expect(readFileSync(LOG, "utf8")).toBe("a file.pdf|https://example.com|");
});

test("without xdg-open: says so, exit 1", () => {
  const p = open(["x"], `${WORK}/sh-only`);
  expect(p.exitCode).toBe(1);
  expect(p.stderr.toString()).toContain("needs xdg-open");
});
