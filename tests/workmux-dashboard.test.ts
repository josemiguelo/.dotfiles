// Tests loadouts/workmux/.loadout/bin/workmux-dashboard.ts: the backend it
// pins. `workmux` is a fake in the throwaway $HOME's ~/.local/bin, which the
// script puts first on PATH, and logs the backend it was given.
// Run: loadout bun test tests/workmux-dashboard.test.ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "workmux-dashboard-")));
const LOG = `${WORK}/workmux.log`;

beforeAll(() => {
  mkdirSync(`${WORK}/.local/bin`, { recursive: true });
  mkdirSync(`${WORK}/.local/lib`);
  writeFileSync(`${WORK}/.local/lib/brew-prefix.sh`, `BREW_PREFIX=${WORK}/brew\n`);
  writeFileSync(`${WORK}/.local/bin/workmux`, `#!/bin/sh\necho "$WORKMUX_BACKEND $*" >> "${LOG}"\n`);
  chmodSync(`${WORK}/.local/bin/workmux`, 0o755);
});
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

/** What the fake workmux got, with $TMUX, $REX_BLOCK and an inherited $WORKMUX_BACKEND as given. */
function run(tmux: string, rex: string, inherited: string) {
  writeFileSync(LOG, "");
  Bun.spawnSync(command("workmux", "workmux-dashboard"), {
    env: { HOME: WORK, PATH: process.env.PATH, TMUX: tmux, REX_BLOCK: rex, WORKMUX_BACKEND: inherited },
    stdio: ["ignore", "ignore", "ignore"],
  });
  return readFileSync(LOG, "utf8").replace(/\n+$/, "");
}

test("kitty's overlay: tmux", () => expect(run("", "", "")).toBe("tmux dashboard"));
test("a tmux popup: tmux", () => expect(run("fake", "", "")).toBe("tmux dashboard"));
test("a Rex terminal: rex", () => expect(run("", "block:1", "")).toBe("rex dashboard"));
test("tmux inside a Rex terminal: tmux", () => expect(run("fake", "block:1", "rex")).toBe("tmux dashboard"));
test("an inherited rex outside Rex: tmux", () => expect(run("", "", "rex")).toBe("tmux dashboard"));
