// tmux-session-cycle, run as a process against a tmux server of its own
// (#tmux/fixture) with real sessions. Inside tmux it goes through goto's
// switch-client, which the fake tmux logs; FAKE_CURRENT_SESSION stands in for
// `display-message -p '#S'`, which needs an attached client.
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { fixture } from "#tmux/fixture";

const f = fixture();
afterAll(() => f.cleanup());
afterEach(() => f.killServer());

/**
 * The session cycling from current goes to, "" when it switches nowhere.
 * The switch itself fails (the test server has no client), and so does the
 * script, with switch-client's exit code.
 */
async function cycle(direction: string, current: string) {
  f.resetCalls();
  last = await f.run("tmux-session-cycle", [direction], { env: { TMUX: "fake", FAKE_CURRENT_SESSION: current } });
  return f.tmuxCalls().match(/^switch-client (?:-c \S+ )?-t (.*)$/m)?.[1] ?? "";
}

let last = { code: -1, out: "", err: "" };
const start = (...names: string[]) => names.forEach((name) => f.tmux("new-session", "-d", "-s", name));

test("excludes floating-* and _bootstrap sessions", async () => {
  start("alpha", "beta", "floating-alpha", "_bootstrap");
  expect(await cycle("next", "alpha")).toBe("beta");
  expect(await cycle("next", "beta")).toBe("alpha");
  expect(await cycle("prev", "alpha")).toBe("beta");
});

describe("cycling", () => {
  test("next and prev from the middle, wrapping at both ends", async () => {
    start("a", "b", "c");
    expect(await cycle("next", "b")).toBe("c");
    expect(await cycle("prev", "b")).toBe("a");
    expect(await cycle("next", "c")).toBe("a");
    expect(await cycle("prev", "a")).toBe("c");
  });

  test("current session not in the list: the first, whatever the direction", async () => {
    start("a", "b", "c");
    expect(await cycle("next", "zzz")).toBe("a");
    expect(await cycle("prev", "zzz")).toBe("a");
  });

  test("from a floating scratchpad: the first real session, for the client that opened it", async () => {
    start("a", "b", "floating-b");
    f.tmux("set-option", "-g", "@floating_target_client", "outer");
    expect(await cycle("next", "floating-b")).toBe("a");
  });

  test("no real sessions: switches nowhere and exits cleanly", async () => {
    start("_bootstrap", "floating-x");
    expect(await cycle("next", "floating-x")).toBe("");
    expect(last.code).toBe(0);
  });

  test("one session: targets itself", async () => {
    start("only");
    expect(await cycle("next", "only")).toBe("only");
  });
});
