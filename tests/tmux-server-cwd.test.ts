// tmux-server-cwd, run as a process against a tmux server of its own
// (#tmux/fixture).
import { afterAll, afterEach, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { fixture } from "#tmux/fixture";

const f = fixture();
afterAll(() => f.cleanup());
afterEach(() => f.killServer());

/** Starts the test server from dir. */
const startFrom = (dir: string) => Bun.spawnSync([`${f.fakebin}/tmux`, "new-session", "-d", "-s", "s"], { cwd: dir, env: f.env });

test("no server: exits 1, printing nothing", async () => {
  const r = await f.run("tmux-server-cwd");
  expect(r.code).toBe(1);
  expect(r.out).toBe("");
});

test("prints the folder the server started from, not a session's", async () => {
  const dir = `${f.work}/started-here`;
  mkdirSync(dir);
  startFrom(dir);
  f.tmux("new-session", "-d", "-s", "elsewhere", "-c", f.home);
  const r = await f.run("tmux-server-cwd");
  expect(r.code).toBe(0);
  expect(r.out).toBe(`${dir}\n`);
});

// Only Linux's /proc gives a deleted folder its " (deleted)" suffix.
test.skipIf(process.platform !== "linux")("a deleted folder shows as deleted", async () => {
  const gone = `${f.work}/gone`;
  mkdirSync(gone);
  startFrom(gone);
  rmSync(gone, { recursive: true });
  expect((await f.run("tmux-server-cwd")).out).toContain(" (deleted)");
});
