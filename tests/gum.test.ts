// Tests #gum (lib/gum.ts), the scripts' gum: arguments, output and exit
// status pass through, stdin isn't read when it isn't a terminal, and
// drainTerminal drops what's waiting on a terminal. Each case is a bun child
// in the repo (so it resolves #gum) with a pipe for stdin holding one line:
// the line left over shows nothing was read. gum is a fake that logs its
// arguments and stdin, prints a line and exits with $FAKE_GUM_RC. The
// terminal's answers to gum's queries are typed into a real pseudo-terminal
// (script(1)) and read back after drainTerminal, and after gum() runs an
// interactive command there.
// Run: loadout bun test tests/gum.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "..");
const WORK = realpathSync(mkdtempSync(join(tmpdir(), "gum-test-")));
const FAKEBIN = `${WORK}/bin`;
const LOG = `${WORK}/gum-calls.log`;
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

mkdirSync(FAKEBIN);
writeFileSync(
  `${FAKEBIN}/gum`,
  '#!/usr/bin/env bash\nprintf "%s|" "$@" >> "$GUM_LOG"; echo >> "$GUM_LOG"\n[ -t 0 ] || [ -z "$GUM_STDIN" ] || sed "s/^/stdin: /" >> "$GUM_LOG"\necho "gum output"\nexit "${FAKE_GUM_RC:-0}"\n',
);
chmodSync(`${FAKEBIN}/gum`, 0o755);

/**
 * code (a module body; `gum`, `confirm` and `drainTerminal` imported) in a bun
 * child, stdin a pipe holding "typed". Prints what the code prints, then
 * left=<the line still on stdin>.
 */
function child(code: string, extra: Record<string, string> = {}) {
  writeFileSync(LOG, "");
  const body = `import { gum, confirm, drainTerminal } from "#gum";\n${code}\nfor await (const l of console) { console.log("left=" + l); break; }`;
  const p = Bun.spawnSync([process.execPath, "-e", body], {
    cwd: REPO,
    // BUN_BE_BUN: loadout runs as plain bun.
    env: { ...process.env, BUN_BE_BUN: "1", PATH: `${FAKEBIN}:${process.env.PATH}`, GUM_LOG: LOG, ...extra },
    stdin: new TextEncoder().encode("typed\n"),
    stdout: "pipe",
    stderr: "pipe",
  });
  return { out: p.stdout.toString().trim(), err: p.stderr.toString(), calls: readFileSync(LOG, "utf8").trim() };
}

describe("an interactive command (spin)", () => {
  const r = child('const r = await gum(["spin", "--title", "Working...", "--", "true", "arg with spaces"], { capture: true }); console.log(JSON.stringify(r));');
  test("passes every argument through unchanged", () => expect(r.calls).toBe("spin|--title|Working...|--|true|arg with spaces|"));
  test("passes gum's output and exit 0 back; reads nothing when stdin isn't a terminal", () =>
    expect(r.out).toBe('{"code":0,"out":"gum output"}\nleft=typed'));
});

describe("failing interactive commands", () => {
  test("keeps gum's exit status 1 (confirm)", () =>
    expect(child('console.log((await gum(["confirm", "Sure?"], { capture: true })).code);', { FAKE_GUM_RC: "1" }).out).toBe("1\nleft=typed"));
  test("keeps gum's exit status 130, cancelled (choose)", () =>
    expect(child('console.log((await gum(["choose", "a", "b"], { capture: true })).code);', { FAKE_GUM_RC: "130" }).out).toBe("130\nleft=typed"));
});

describe("a non-interactive command (log)", () => {
  const r = child('console.log((await gum(["log", "--level", "info", "hello"])).code);');
  test("passes arguments through", () => expect(r.calls).toBe("log|--level|info|hello|"));
  test("its output on this terminal, not captured; exit 0, nothing read", () => expect(r.out).toBe("gum output\n0\nleft=typed"));
});

describe("input and confirm", () => {
  test("input is gum's stdin, not the terminal's", () => {
    const r = child('await gum(["choose"], { capture: true, input: "a\\nb\\n" });', { GUM_STDIN: "1" });
    expect(r.calls).toBe("choose|\nstdin: a\nstdin: b");
    expect(r.out).toBe("left=typed");
  });
  test("confirm: true for yes, the prompt after --", () => {
    const r = child('console.log(await confirm("--bare?"));');
    expect(r.calls).toBe("confirm|--|--bare?|");
    expect(r.out).toBe("gum output\ntrue\nleft=typed");
  });
  test("confirm: false for no or a cancel", () =>
    expect(child('console.log(await confirm("x"), await confirm("y"));', { FAKE_GUM_RC: "1" }).out).toBe("gum output\ngum output\nfalse false\nleft=typed"));
});

// script(1) runs a command on a pseudo-terminal, its arguments the other way
// round on macOS.
const inPty = (cmd: string[]) =>
  process.platform === "darwin" ? ["script", "-q", "/dev/null", ...cmd] : ["script", "-qfec", cmd.map((a) => `'${a}'`).join(" "), "/dev/null"];

describe("drainTerminal, on a terminal", () => {
  // In the pty: wait for the typed answers to arrive, drain them (or not),
  // then read what's left with a 0.3s timeout.
  const PTY_SCRIPT = `${WORK}/in-pty.sh`;
  writeFileSync(
    PTY_SCRIPT,
    [
      "sleep 0.5",
      // A size first: gum panics on a terminal 0 columns wide.
      "stty cols 80 rows 24",
      '[ "$1" != drain ] || BUN_BE_BUN=1 "$2" -e \'import { drainTerminal } from "#gum"; await drainTerminal();\'',
      // gum() running confirm, which leaves the answers behind as it exits.
      `[ "$1" != gum ] || PATH="${FAKEBIN}:$PATH" GUM_LOG="${LOG}" BUN_BE_BUN=1 "$2" -e 'import { gum } from "#gum"; await gum(["confirm", "Sure?"]);'`,
      'stty -icanon -echo min 0 time 3; left=$(cat); stty sane',
      'printf "%s" "$left" > "$3"',
    ].join("\n"),
  );
  const left = (mode: string) => {
    const out = `${WORK}/left-${mode}`;
    const p = Bun.spawn(inPty(["sh", PTY_SCRIPT, mode, process.execPath, out]), {
      cwd: REPO,
      env: process.env,
      stdin: "pipe",
      stdout: "ignore",
      stderr: "ignore",
    });
    // gum 2's queries' answers, as the terminal sends them.
    p.stdin.write("2026;2$y2027;0$y");
    p.stdin.flush();
    return p.exited.then(() => readFileSync(out, "utf8"));
  };
  test("without it, the answers stay, to be read by what comes next", async () => expect(await left("keep")).toBe("2026;2$y2027;0$y"), 20000);
  test("drops them", async () => expect(await left("drain")).toBe(""), 20000);
  test("gum() drains after an interactive command: nothing left", async () => {
    writeFileSync(LOG, "");
    expect(await left("gum")).toBe("");
    expect(readFileSync(LOG, "utf8").trim()).toBe("confirm|Sure?|");
  }, 20000);
});
