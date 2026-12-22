// Tests loadouts/herdr/.loadout/bin/mux-which.ts: what the shell and Neovim
// callers read the terminal's multiplexer from (the rule itself: mux.test.ts).
// Run: loadout bun test tests/mux-which.test.ts
import { describe, expect, test } from "bun:test";
import { command } from "./command-fixture.ts";

/** mux-which with exactly `env` (and a PATH for loadout's sh); its exit code, stdout and stderr. */
function run(env: Record<string, string>) {
  const p = Bun.spawnSync(command("herdr", "mux-which"), { env: { PATH: "/usr/bin:/bin", HOME: "/nonexistent", ...env }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("mux-which", () => {
  test.each([
    [{ TMUX: "x" }, "tmux"],
    [{ HC_TERMINAL_ID: "t5" }, "herdr"],
    [{ REX_BLOCK: "block:1" }, "rex"],
    [{ KITTY_WINDOW_ID: "2" }, "tmux"],
    [{ LOADOUT_MUX: "herdr", TMUX: "x" }, "herdr"],
  ])("%j prints %s", (env, want) => {
    expect(run(env)).toEqual({ code: 0, out: `${want}\n`, err: "" });
  });
  test("no marker: nothing on stdout, the fix on stderr, exit 1", () => {
    const r = run({});
    expect(r.code).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toContain("mux-which: this terminal isn't tmux, Rex, Herdr or a kitty window: set LOADOUT_MUX to tmux, rex, herdr");
  });
  test("two markers", () => {
    const r = run({ REX_BLOCK: "b", HC_TERMINAL_ID: "t1" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("Herdr terminal");
  });
});
