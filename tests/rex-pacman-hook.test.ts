// Tests rex-pacman-hook (loadouts/rex/.loadout/bin) through Omarchy's
// pre-refresh-pacman hook (loadouts/rex/home/…/pre-refresh-pacman.d/
// executable_rex), run with bash as omarchy-hook runs it, the command a shim
// in the throwaway $HOME's ~/.local/bin, against a throwaway /etc
// (REX_PACMAN_ROOT) and a fake `sudo` that runs its arguments.
// Run: loadout bun test tests/rex-pacman-hook.test.ts
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO, shim } from "./command-fixture.ts";

const HOOK = `${REPO}/loadouts/rex/home/private_dot_config/omarchy/hooks/pre-refresh-pacman.d/executable_rex`;
const WORK = realpathSync(mkdtempSync(join(tmpdir(), "rex-pacman-hook-")));
const ETC = `${WORK}/root/etc`;
const BIN = `${WORK}/bin`;

beforeAll(() => {
  mkdirSync(`${WORK}/home/.local/bin`, { recursive: true });
  mkdirSync(BIN);
  shim(`${WORK}/home/.local/bin`, "rex", "rex-pacman-hook");
  writeFileSync(`${BIN}/sudo`, `#!/bin/sh\necho "$*" >> "${WORK}/sudo.log"\nexec "$@"\n`);
  chmodSync(`${BIN}/sudo`, 0o755);
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));
beforeEach(() => {
  rmSync(`${WORK}/root`, { recursive: true, force: true });
  rmSync(`${WORK}/sudo.log`, { force: true });
  mkdirSync(`${ETC}/pacman.d`, { recursive: true });
  writeFileSync(`${ETC}/pacman.conf`, "[core]\nInclude = /etc/pacman.d/mirrorlist\n");
});

/** The hook through bash, as omarchy-hook runs it; pacman.conf after it. */
function run() {
  const p = Bun.spawnSync(["bash", HOOK], {
    env: { HOME: `${WORK}/home`, PATH: `${BIN}:${process.env.PATH}`, REX_PACMAN_ROOT: `${WORK}/root` },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(p.exitCode).toBe(0);
  return readFileSync(`${ETC}/pacman.conf`, "utf8");
}

test("both repo files there, neither included: both Includes put back, through sudo", () => {
  writeFileSync(`${ETC}/pacman.d/rex.conf`, "");
  writeFileSync(`${ETC}/pacman.d/rex-rune.conf`, "");
  expect(run()).toBe(
    "[core]\nInclude = /etc/pacman.d/mirrorlist\nInclude = /etc/pacman.d/rex.conf\nInclude = /etc/pacman.d/rex-rune.conf\n",
  );
  expect(readFileSync(`${WORK}/sudo.log`, "utf8")).toContain(`tee -a ${ETC}/pacman.conf`);
});

test("an Include already there: left alone, not added twice", () => {
  writeFileSync(`${ETC}/pacman.d/rex.conf`, "");
  writeFileSync(`${ETC}/pacman.conf`, "[core]\nInclude = /etc/pacman.d/rex.conf\n");
  expect(run()).toBe("[core]\nInclude = /etc/pacman.d/rex.conf\n");
});

test("no repo file: no Include for it, no sudo", () => {
  writeFileSync(`${ETC}/pacman.d/rex-rune.conf`, "");
  expect(run()).toBe("[core]\nInclude = /etc/pacman.d/mirrorlist\nInclude = /etc/pacman.d/rex-rune.conf\n");
  rmSync(`${ETC}/pacman.d/rex-rune.conf`);
  rmSync(`${WORK}/sudo.log`);
  writeFileSync(`${ETC}/pacman.conf`, "[core]\n");
  expect(run()).toBe("[core]\n");
  expect(() => readFileSync(`${WORK}/sudo.log`)).toThrow();
});
