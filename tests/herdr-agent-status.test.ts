// Tests loadouts/herdr/.loadout/bin/herdr-agent-status.ts and #herdr's status
// helpers: the OSC 7501 report a hook sends to the tab above it. The command
// runs on a pty of its own, whose device it finds as the nearest terminal.
// Run: loadout bun test tests/herdr-agent-status.test.ts
import { describe, expect, test } from "bun:test";
import { ancestorTty, statusSequence } from "#herdr";
import { command } from "./command-fixture.ts";
import { onPty } from "./pty.ts";

const ESC = "\x1b";

describe("statusSequence", () => {
  test("a state, with and without the app", () => {
    expect(statusSequence("working")).toBe(`${ESC}]7501;state=working${ESC}\\`);
    expect(statusSequence("done", "cursor-agent")).toBe(`${ESC}]7501;state=done:app=cursor-agent${ESC}\\`);
  });
});

describe("ancestorTty", () => {
  const tree: Record<number, { tty?: string; ppid?: number }> = {
    10: { ppid: 9 },
    9: { ppid: 8 },
    8: { tty: "ttys003", ppid: 7 },
    7: { tty: "ttys001", ppid: 1 },
    20: { ppid: 21 },
    21: { ppid: 1 },
  };
  const lookup = (pid: number) => tree[pid];
  test("the nearest process on a terminal, not the furthest", () => expect(ancestorTty(10, lookup)).toBe("/dev/ttys003"));
  test("the process itself when it has one", () => expect(ancestorTty(7, lookup)).toBe("/dev/ttys001"));
  test("a Linux device keeps its folder", () => expect(ancestorTty(5, (pid) => (pid === 5 ? { tty: "pts/3", ppid: 1 } : undefined))).toBe("/dev/pts/3"));
  test("none above: undefined", () => expect(ancestorTty(20, lookup)).toBeUndefined());
  test("a pid ps doesn't know: undefined", () => expect(ancestorTty(99, lookup)).toBeUndefined());
  test("a loop in the tree ends", () => expect(ancestorTty(1000, (pid) => ({ ppid: pid === 1000 ? 1001 : 1000 }))).toBeUndefined());
});

/** herdr-agent-status on a pty, in a Herdr terminal ($HC_TERMINAL_ID) unless `env` says otherwise; its exit code and all it printed. */
function run(args: string[], env: Record<string, string> = { HC_TERMINAL_ID: "t1" }) {
  return onPty(command("herdr", "herdr-agent-status", ...args), { env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME, ...env } });
}

describe("herdr-agent-status", () => {
  test("reports to the terminal it runs on, and answers the hook with {}", async () => {
    const { code, out } = await run(["working", "--app", "cursor-agent"]);
    expect(code).toBe(0);
    expect(out).toContain(`${ESC}]7501;state=working:app=cursor-agent${ESC}\\`);
    expect(out).toContain("{}");
  });
  test("every state, and no app", async () => {
    for (const state of ["idle", "working", "done", "blocked", "error"]) {
      const { code, out } = await run([state]);
      expect(code).toBe(0);
      expect(out).toContain(`${ESC}]7501;state=${state}${ESC}\\`);
    }
  });
  test("outside a Herdr terminal it reports nothing and still answers", async () => {
    const { code, out } = await run(["done"], {});
    expect(code).toBe(0);
    expect(out).not.toContain("7501");
    expect(out).toContain("{}");
  });
  test("reads the hook's JSON from stdin without trouble", async () => {
    const p = Bun.spawn(command("herdr", "herdr-agent-status", "idle"), { env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME!, HC_TERMINAL_ID: "t1" }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    p.stdin.write(JSON.stringify({ hook_event_name: "stop", conversation_id: "c1" }));
    p.stdin.end();
    expect(await p.exited).toBe(0);
    expect(await new Response(p.stdout).text()).toBe("{}\n");
  });
  test.each([[[]], [["sleeping"]], [["done", "--app"]], [["done", "--other", "x"]], [["done", "extra"]]])("bad arguments %j: the usage, exit 1", async (args) => {
    const { code, out } = await run(args);
    expect(code).toBe(1);
    expect(out).toContain("usage: herdr-agent-status <idle|working|done|blocked|error>");
  });
});
