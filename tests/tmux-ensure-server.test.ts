// tmux-ensure-server, run as a process against a tmux server of its own
// (#tmux/fixture): it starts the server from $HOME, and warns when the
// running one's folder is gone. The zsh tmux function that calls it is
// test-tmux-plugin.zsh's.
import { afterAll, afterEach, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { fixture } from "#tmux/fixture";

const f = fixture();
afterAll(() => f.cleanup());
afterEach(() => f.killServer());

const PROJECT = `${f.work}/project`;
mkdirSync(PROJECT);

const serverCwd = async () => (await f.run("tmux-server-cwd")).out.trim();

test("no server: starts one rooted at $HOME, with the _bootstrap session", async () => {
  const r = await f.run("tmux-ensure-server", [], { cwd: PROJECT });
  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(f.sessions()).toBe("_bootstrap");
  expect(await serverCwd()).toBe(f.home);
});

test("a server running: quiet, and no duplicate _bootstrap", async () => {
  await f.run("tmux-ensure-server", [], { cwd: PROJECT });
  f.tmux("new-session", "-d", "-s", "a");
  const r = await f.run("tmux-ensure-server", [], { cwd: PROJECT });
  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(f.sessions()).toBe("_bootstrap a");
});

// Only Linux's /proc gives a deleted folder its " (deleted)" suffix.
test.skipIf(process.platform !== "linux")("a server running from a deleted folder: warns that only a restart fixes it", async () => {
  const gone = `${f.work}/gone`;
  mkdirSync(gone);
  Bun.spawnSync([`${f.fakebin}/tmux`, "new-session", "-d", "-s", "old"], { cwd: gone, env: f.env });
  rmSync(gone, { recursive: true });
  const r = await f.run("tmux-ensure-server", [], { cwd: PROJECT });
  expect(r.code).toBe(0);
  expect(r.err).toContain(`deleted folder (${gone})`);
  expect(f.sessions()).toBe("old");
});
