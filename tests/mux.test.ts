// Tests lib/mux.ts (#mux): whether a terminal's own markers say it's Herdr's.
// Run: loadout bun test tests/mux.test.ts
import { describe, expect, test } from "bun:test";
import { MuxError, resolveMux } from "#mux";

const mux = (env: Record<string, string>) => resolveMux(env);
const KEYS = ["LOADOUT_MUX", "TMUX", "HC_TERMINAL_ID", "KITTY_WINDOW_ID"];

test("a Herdr terminal", () => expect(mux({ HC_TERMINAL_ID: "t5" })).toBe("herdr"));

describe("LOADOUT_MUX", () => {
  test("herdr wins over every marker", () => expect(mux({ LOADOUT_MUX: "herdr", TMUX: "x", KITTY_WINDOW_ID: "2" })).toBe("herdr"));
  test("settles two markers", () => expect(mux({ LOADOUT_MUX: "herdr", HC_TERMINAL_ID: "t5", KITTY_WINDOW_ID: "2" })).toBe("herdr"));
  test("is for a terminal with no marker", () => expect(mux({ LOADOUT_MUX: "herdr" })).toBe("herdr"));
  test("empty is unset", () => {
    expect(mux({ LOADOUT_MUX: "", HC_TERMINAL_ID: "t5" })).toBe("herdr");
    expect(() => mux({ LOADOUT_MUX: "" })).toThrow(MuxError);
  });
  test.each(["tmux", "rex", "kitty"])("%s: refused, even in a Herdr terminal", (name) => {
    expect(() => mux({ LOADOUT_MUX: name, HC_TERMINAL_ID: "t5" })).toThrow(MuxError);
    expect(() => mux({ LOADOUT_MUX: name, HC_TERMINAL_ID: "t5" })).toThrow(`LOADOUT_MUX=${name} isn't one of herdr`);
  });
});

describe("what it refuses, with the fix in the message", () => {
  test.each([
    ["tmux", { TMUX: "/tmp/tmux-1/default,1,0" }, "tmux, not a Herdr terminal"],
    ["tmux in a Herdr terminal", { TMUX: "x", HC_TERMINAL_ID: "t5" }, "tmux, not a Herdr terminal"],
    ["tmux in a kitty window", { TMUX: "x", KITTY_WINDOW_ID: "2" }, "tmux, not a Herdr terminal"],
    ["a kitty window", { KITTY_WINDOW_ID: "2" }, "not a Herdr terminal"],
    ["no marker", {}, "not a Herdr terminal"],
    ["unrelated variables", { TERM_PROGRAM: "ghostty", SHELL: "/bin/zsh" }, "not a Herdr terminal"],
    ["Herdr and kitty, both named", { HC_TERMINAL_ID: "t1", KITTY_WINDOW_ID: "2" }, "a Herdr terminal ($HC_TERMINAL_ID) and a kitty window ($KITTY_WINDOW_ID)"],
  ] as [string, Record<string, string>, string][])("%s", (_name, env, why) => {
    expect(() => mux(env)).toThrow(MuxError);
    expect(() => mux(env)).toThrow(why);
    expect(() => mux(env)).toThrow("set LOADOUT_MUX to herdr");
  });
});

test("reads this process's environment by default", () => {
  const saved = { ...process.env };
  try {
    for (const key of KEYS) delete process.env[key];
    process.env.HC_TERMINAL_ID = "t9";
    expect(resolveMux()).toBe("herdr");
  } finally {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
