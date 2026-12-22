// Tests lib/mux.ts (#mux): the multiplexer a terminal's own markers name.
// Run: loadout bun test tests/mux.test.ts
import { describe, expect, test } from "bun:test";
import { MuxError, resolveMux } from "#mux";

const mux = (env: Record<string, string>) => resolveMux(env);

describe("a terminal with one marker", () => {
  test("tmux", () => expect(mux({ TMUX: "/tmp/tmux-1/default,1,0" })).toBe("tmux"));
  test("Herdr", () => expect(mux({ HC_TERMINAL_ID: "t5" })).toBe("herdr"));
  test("Rex", () => expect(mux({ REX_BLOCK: "block:1" })).toBe("rex"));
  test("a kitty window with no tmux runs tmux", () => expect(mux({ KITTY_WINDOW_ID: "2" })).toBe("tmux"));
});

describe("tmux is the innermost layer", () => {
  test("tmux in a kitty window", () => expect(mux({ TMUX: "x", KITTY_WINDOW_ID: "2" })).toBe("tmux"));
  test("tmux in a Rex terminal", () => expect(mux({ TMUX: "x", REX_BLOCK: "block:1" })).toBe("tmux"));
  test("tmux in a Herdr terminal", () => expect(mux({ TMUX: "x", HC_TERMINAL_ID: "t5" })).toBe("tmux"));
});

describe("LOADOUT_MUX", () => {
  test("wins over every marker", () => expect(mux({ LOADOUT_MUX: "herdr", TMUX: "x", REX_BLOCK: "b" })).toBe("herdr"));
  test("settles two outer markers", () => expect(mux({ LOADOUT_MUX: "rex", REX_BLOCK: "b", KITTY_WINDOW_ID: "2" })).toBe("rex"));
  test("is for a terminal with no marker", () => expect(mux({ LOADOUT_MUX: "tmux" })).toBe("tmux"));
  test("empty is unset", () => expect(mux({ LOADOUT_MUX: "", REX_BLOCK: "b" })).toBe("rex"));
  test("only the three names", () => expect(() => mux({ LOADOUT_MUX: "kitty" })).toThrow(/isn't one of tmux, rex, herdr/));
});

describe("what it refuses", () => {
  test("no marker: the fix is in the message", () => {
    expect(() => mux({})).toThrow(MuxError);
    expect(() => mux({})).toThrow(/set LOADOUT_MUX to tmux, rex, herdr/);
  });
  test("unrelated variables are no marker", () => expect(() => mux({ TERM_PROGRAM: "ghostty", SHELL: "/bin/zsh" })).toThrow(MuxError));
  test("two outer markers name both", () => {
    expect(() => mux({ REX_BLOCK: "b", KITTY_WINDOW_ID: "2" })).toThrow(/a Rex terminal \(\$REX_BLOCK\) and a kitty window \(\$KITTY_WINDOW_ID\)/);
  });
  test("Herdr and Rex", () => expect(() => mux({ HC_TERMINAL_ID: "t1", REX_BLOCK: "b" })).toThrow(/Herdr terminal.*Rex terminal/));
});

test("reads this process's environment by default", () => {
  const saved = { ...process.env };
  try {
    for (const key of ["LOADOUT_MUX", "TMUX", "HC_TERMINAL_ID", "REX_BLOCK", "KITTY_WINDOW_ID"]) delete process.env[key];
    process.env.HC_TERMINAL_ID = "t9";
    expect(resolveMux()).toBe("herdr");
  } finally {
    for (const key of ["LOADOUT_MUX", "TMUX", "HC_TERMINAL_ID", "REX_BLOCK", "KITTY_WINDOW_ID"]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
