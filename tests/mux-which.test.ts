// Tests loadouts/herdr/.loadout/bin/mux-which.ts: what shell scripts and agents
// ask whether the terminal is Herdr's (the rule itself: mux.test.ts).
// Run: loadout bun test tests/mux-which.test.ts
import { describe, expect, test } from "bun:test";
import { command } from "./command-fixture.ts";

/** mux-which with exactly `env` (and a PATH for loadout's sh); its exit code, stdout and stderr. */
function run(env: Record<string, string>) {
  const p = Bun.spawnSync(command("herdr", "mux-which"), { env: { PATH: "/usr/bin:/bin", HOME: "/nonexistent", ...env }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("mux-which", () => {
  test.each([[{ HC_TERMINAL_ID: "t5" }], [{ LOADOUT_MUX: "herdr", TMUX: "x" }]] as [Record<string, string>][])("%j prints herdr", (env) => {
    expect(run(env)).toEqual({ code: 0, out: "herdr\n", err: "" });
  });
  test.each([
    [{}, "this is not a Herdr terminal: set LOADOUT_MUX to herdr"],
    [{ KITTY_WINDOW_ID: "2" }, "this is not a Herdr terminal: set LOADOUT_MUX to herdr"],
    [{ TMUX: "x", HC_TERMINAL_ID: "t5" }, "this terminal is tmux, not a Herdr terminal: set LOADOUT_MUX to herdr"],
    [{ HC_TERMINAL_ID: "t5", KITTY_WINDOW_ID: "2" }, "a Herdr terminal ($HC_TERMINAL_ID) and a kitty window ($KITTY_WINDOW_ID)"],
    [{ LOADOUT_MUX: "tmux" }, "LOADOUT_MUX=tmux isn't one of herdr"],
  ] as [Record<string, string>, string][])("%j: nothing on stdout, why on stderr, exit 1", (env, why) => {
    const r = run(env);
    expect(r.code).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toStartWith("mux-which: ");
    expect(r.err).toContain(why);
  });
});
