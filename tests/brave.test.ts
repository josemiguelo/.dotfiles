// Tests loadouts/brave/.loadout/lib/brave.ts (#brave): which running Braves
// lack an extension, read from a fixture /proc.
// Run: loadout bun test tests/brave.test.ts
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bravesWithout } from "#brave";

const EXT = "/home/u/.local/share/intentional/extension";
const BRAVE = "/opt/brave-bin/brave";
let proc: string;

beforeEach(() => {
  proc = mkdtempSync(join(tmpdir(), "brave-proc-"));
});
afterEach(() => rmSync(proc, { recursive: true, force: true }));

/** A process with this command line, NUL after each argument, as /proc shows most. */
function running(pid: string, ...argv: string[]) {
  mkdirSync(`${proc}/${pid}`);
  writeFileSync(`${proc}/${pid}/cmdline`, argv.map((a) => `${a}\0`).join(""));
}

/** A Brave, whose command line is one string once it has started. */
const brave = (pid: string, ...args: string[]) => running(pid, [BRAVE, ...args].join(" "));

test("no Brave", () => {
  running("1", "/usr/lib/systemd/systemd");
  running("2", "bash", "/usr/bin/brave");
  running("3"); // a kernel thread
  mkdirSync(`${proc}/4`); // ended meanwhile
  mkdirSync(`${proc}/self`);
  expect(bravesWithout(EXT, proc)).toEqual([]);
});

test("started with the extension among others", () => {
  brave("10", `--load-extension=/x/copy-url,${EXT}`);
  expect(bravesWithout(EXT, proc)).toEqual([]);
});

test("started without it, or with no --load-extension", () => {
  brave("10", "--load-extension=/x/copy-url", "--no-startup-window");
  brave("20");
  expect(bravesWithout(EXT, proc).sort()).toEqual(["10", "20"]);
});

test("another extension's folder that starts the same isn't it", () => {
  brave("10", `--load-extension=${EXT}-old`);
  expect(bravesWithout(EXT, proc)).toEqual(["10"]);
});

test("only the last --load-extension counts", () => {
  brave("10", `--load-extension=${EXT}`, "--load-extension=/x/copy-url");
  expect(bravesWithout(EXT, proc)).toEqual(["10"]);
});

test("a child process isn't a Brave of its own", () => {
  brave("10", `--load-extension=${EXT}`);
  brave("11", "--type=zygote");
  expect(bravesWithout(EXT, proc)).toEqual([]);
});

test("a Brave that hasn't rewritten its command line yet", () => {
  running("10", BRAVE, "--load-extension=/x/copy-url", "--no-startup-window");
  running("20", BRAVE, `--load-extension=/x/copy-url,${EXT}`, "--no-startup-window");
  expect(bravesWithout(EXT, proc)).toEqual(["10"]);
});
