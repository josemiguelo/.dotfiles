// tmux-goto, run as a process against a tmux server of its own (#tmux/fixture).
// The fake tmux logs every call, so the assertions check exact arguments:
// goto's own output isn't very telling (mostly tmux side effects). Fake
// target and client names don't exist on the test server, so tmux fails on
// them for real; that's expected: the assertions check the call was made
// correctly, not that the target existed. FAKE_CURRENT_SESSION stands in for
// `display-message -p '#S'`, which needs an attached client. The attach and
// the plain switch replace the command's process (#terminal's exec): the fake
// tmux runs as the command's own pid.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fixture } from "#tmux/fixture";
import { IN_PROCESS } from "./command-fixture.ts";

const f = fixture();

beforeAll(() => {
  // A persistent session so the test server doesn't exit-empty between calls
  // (needed for global options like @floating_target_client to stick).
  f.tmux("new-session", "-d", "-s", "_test_anchor");
});
afterAll(() => f.cleanup());

async function goto(target: string, env: Record<string, string>) {
  f.resetCalls();
  const r = await f.run("tmux-goto", target ? [target] : [], { env });
  return { ...r, calls: f.tmuxCalls() };
}

test("empty target: makes no tmux calls at all", async () => {
  const { calls, code } = await goto("", { TMUX: "fake" });
  expect(calls).toBe("");
  expect(code).toBe(0);
});

test("outside tmux: attaches directly", async () => {
  expect((await goto("some-session", {})).calls).toContain("attach-session -t some-session");
});

describe("inside tmux, non-floating", () => {
  test("switches the client directly, and touches no popup", async () => {
    const { calls } = await goto("some-session", { TMUX: "fake", FAKE_CURRENT_SESSION: "real-session" });
    expect(calls).toContain("switch-client -t some-session");
    expect(calls).not.toContain("detach-client");
  });
});

describe("inside the floating scratchpad", () => {
  test("switches the client that opened the popup and closes the popup", async () => {
    f.tmux("set-option", "-g", "@floating_target_client", "the-outer-client");
    const { calls } = await goto("some-session", { TMUX: "fake", FAKE_CURRENT_SESSION: "floating-parent", FAKE_POPUP_CLIENT: "the-popup-client" });
    expect(calls).toContain("switch-client -c the-outer-client -t some-session");
    expect(calls).toContain("detach-client -t the-popup-client");
  });

  test("no attached popup client: skips detach-client rather than detaching nothing", async () => {
    const { calls } = await goto("some-session", { TMUX: "fake", FAKE_CURRENT_SESSION: "floating-parent" });
    expect(calls).not.toContain("detach-client");
  });

  test("no captured outer client: skips switching it, still closes the popup", async () => {
    f.tmux("set-option", "-gu", "@floating_target_client");
    const { calls } = await goto("some-session", { TMUX: "fake", FAKE_CURRENT_SESSION: "floating-parent", FAKE_POPUP_CLIENT: "the-popup-client" });
    expect(calls).not.toContain("switch-client -c");
    expect(calls).toContain("detach-client -t the-popup-client");
  });
});

// Before loadout 1.2.0 the command runs in a child of loadout: the pid is loadout's.
describe.skipIf(!IN_PROCESS)("the command becomes tmux: no Bun process waits under the client", () => {
  test("outside tmux, the attach", async () => {
    const r = await goto("some-session", {});
    expect(f.tmuxPid("attach-session -t some-session")).toBe(r.pid);
  });
  test("inside tmux, the switch", async () => {
    const r = await goto("some-session", { TMUX: "fake", FAKE_CURRENT_SESSION: "real-session" });
    expect(f.tmuxPid("switch-client -t some-session")).toBe(r.pid);
  });
});
