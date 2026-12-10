// Tests ff and eff (loadouts/fzf/.loadout/bin, #ff): fzf gets the preview and
// the options given, kitty's image preview only straight in kitty, eff opens
// the pick in $EDITOR and nothing when the picker is cancelled. fzf, bat and
// the editor are fakes that log their arguments, in a throwaway $HOME.
// Run: loadout bun test tests/ff.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "ff-test-")));
const H = `${WORK}/home`;
const FAKEBIN = `${WORK}/bin`;
const LOG = `${WORK}/calls.log`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

mkdirSync(H);
mkdirSync(FAKEBIN);
const fake = (name: string, body: string) => {
  writeFileSync(`${FAKEBIN}/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(`${FAKEBIN}/${name}`, 0o755);
};
// fzf: logs each argument on a line of its own, prints $FAKE_PICK, exits $FAKE_FZF_STATUS.
fake("fzf", 'for a in "$@"; do echo "fzf: $a" >> "$LOG"; done; [ -z "$FAKE_PICK" ] || echo "$FAKE_PICK"; exit "${FAKE_FZF_STATUS:-0}"');
fake("bat", "exit 0");
// A PATH with fzf but no bat.
mkdirSync(`${WORK}/nobat`);
symlinkSync(`${FAKEBIN}/fzf`, `${WORK}/nobat/fzf`);
symlinkSync("/bin/sh", `${WORK}/nobat/sh`);
fake("editor", 'echo "editor: $*" >> "$LOG"');

function run(name: string, args: string[] = [], extra: Record<string, string> = {}) {
  writeFileSync(LOG, "");
  const p = Bun.spawnSync(command("fzf", name, ...args), {
    env: { HOME: H, PATH: `${FAKEBIN}:/usr/bin:/bin`, LOG, TERM: "xterm-256color", EDITOR: "editor", ...extra },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString().trim(), err: p.stderr.toString(), calls: existsSync(LOG) ? readFileSync(LOG, "utf8") : "" };
}

describe("ff", () => {
  test("fzf with bat's preview and the options given; prints the pick", () => {
    const r = run("ff", ["--multi"], { FAKE_PICK: "a.txt" });
    expect(r.code).toBe(0);
    expect(r.out).toBe("a.txt");
    expect(r.calls).toBe("fzf: --preview\nfzf: bat --style=numbers --color=always {}\nfzf: --multi\n");
  });
  test("straight in kitty: images through kitty icat", () => {
    expect(run("ff", [], { TERM: "xterm-kitty" }).calls).toContain("kitty icat --clear");
  });
  test("passes fzf's status on", () => expect(run("ff", [], { FAKE_FZF_STATUS: "130" }).code).toBe(130));
  test("without bat: says so, exit 1", () => {
    const r = run("ff", [], { PATH: `${WORK}/nobat` });
    expect(r.code).toBe(1);
    expect(r.err).toContain("ff: needs bat");
  });
});

describe("eff", () => {
  test("opens the pick in $EDITOR", () => {
    const r = run("eff", [], { FAKE_PICK: "dir/a b.txt" });
    expect(r.code).toBe(0);
    expect(r.calls).toContain("editor: dir/a b.txt\n");
  });
  test("cancelled: opens nothing, fzf's status", () => {
    const r = run("eff", [], { FAKE_FZF_STATUS: "130" });
    expect(r.code).toBe(130);
    expect(r.calls).not.toContain("editor:");
  });
  test("nothing picked: opens nothing, exit 1", () => {
    const r = run("eff");
    expect(r.code).toBe(1);
    expect(r.calls).not.toContain("editor:");
  });
});
