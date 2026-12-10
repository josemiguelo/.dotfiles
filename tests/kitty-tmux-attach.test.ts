// kitty-tmux-attach's choice of start directory: the pane of the tmux client
// that runs in the kitty window the overlay was opened from, not whichever
// client tmux considers current. Runs the script as a process with fake kitty
// and tmux (#tmux/fixture's world, its tmux replaced), so this never touches
// real windows or sessions; a fake fzf records the directory the picker
// starts in and that it's the inline one.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { fixture } from "#tmux/fixture";

const f = fixture();
const FZF = `${f.work}/fzf`;
// The two clients' pane paths, and the overlay's own directory.
const PROJECT = `${f.work}/project`;
const TRIES = `${f.work}/tries`;
const OVERLAY = `${f.work}/overlay`;

beforeAll(() => {
  for (const dir of [FZF, PROJECT, TRIES, OVERLAY]) mkdirSync(dir);
  // Fake kitty: prints $KITTY_JSON, or fails when KITTY_FAIL is set (remote control off).
  f.fake("kitty", `[ -z "$KITTY_FAIL" ] || exit 1\nprintf '%s' "$KITTY_JSON"`);
  // Fake tmux: a server with no sessions to list, and two attached clients,
  // each on its own tty with its own pane path. TMUX_NO_SERVER makes
  // list-clients fail, as it does with no server running.
  f.fake(
    "tmux",
    `case "$1" in
  list-clients) [ -z "$TMUX_NO_SERVER" ] || exit 1; printf '%s\\n' "999 /dev/ttys005" "4242 /dev/ttys009" ;;
  display-message)
    # called as: display-message -p -c <tty> '#{pane_current_path}'
    case "$4" in /dev/ttys009) echo "${PROJECT}" ;; /dev/ttys005) echo "${TRIES}" ;; esac ;;
esac
exit 0`,
  );
  f.fake("fzf", `printf '%s\\n' "\${0##*/}" > "${FZF}/picker"; pwd -P > "${FZF}/pwd"; printf '%s' "$PATH" > "${FZF}/path"; cat >/dev/null`);
  f.fake("fzf-tmux", `printf '%s\\n' "\${0##*/}" > "${FZF}/picker"; pwd -P > "${FZF}/pwd"; cat >/dev/null`);
});
afterAll(() => f.cleanup());

// kitty @ ls --match state:overlay_parent output, shaped like kitty's
// (os_windows > tabs > windows > foreground_processes).
const PARENT_JSON = '[{"tabs":[{"windows":[{"id":6,"foreground_processes":[{"pid":4242,"cmdline":["tmux","attach"]}]}]}]}]';
// A client attached through the picker: tmux plus the scripts that started
// it, so the window has several foreground pids.
const MULTI_JSON =
  '[{"tabs":[{"windows":[{"id":6,"foreground_processes":[{"pid":4242,"cmdline":["tmux","attach"]},{"pid":4241,"cmdline":["bun","tmux-goto"]},{"pid":4200,"cmdline":["bun","tmux-attach"]}]}]}]}]';
const SHELL_JSON = '[{"tabs":[{"windows":[{"id":6,"foreground_processes":[{"pid":111,"cmdline":["zsh"]}]}]}]}]';

/** The directory the picker starts in, and which picker it is. */
async function startDir(env: Record<string, string>) {
  rmSync(`${FZF}/pwd`, { force: true });
  const r = await f.run("kitty-tmux-attach", [], { cwd: OVERLAY, env });
  expect(r.code).toBe(0);
  expect(readFileSync(`${FZF}/picker`, "utf8").trim()).toBe("fzf");
  return readFileSync(`${FZF}/pwd`, "utf8").trim();
}

describe("start directory", () => {
  test("parent window's tmux client: that client's pane, not the other client's", async () => {
    expect(await startDir({ KITTY_JSON: PARENT_JSON })).toBe(PROJECT);
  });

  test("several foreground pids (client started by the picker): still finds the client", async () => {
    expect(await startDir({ KITTY_JSON: MULTI_JSON })).toBe(PROJECT);
  });

  test("parent window running no tmux client: the overlay's own directory", async () => {
    expect(await startDir({ KITTY_JSON: SHELL_JSON })).toBe(OVERLAY);
  });

  test("kitty remote control unavailable: the overlay's own directory", async () => {
    expect(await startDir({ KITTY_JSON: PARENT_JSON, KITTY_FAIL: "1" })).toBe(OVERLAY);
  });

  test("no tmux server: the overlay's own directory", async () => {
    expect(await startDir({ KITTY_JSON: PARENT_JSON, TMUX_NO_SERVER: "1" })).toBe(OVERLAY);
  });
});

test("puts ~/.local/bin and Homebrew's bin (brew-prefix.sh) first on PATH, as a login shell would", async () => {
  await startDir({ KITTY_JSON: SHELL_JSON });
  expect(readFileSync(`${FZF}/path`, "utf8")).toBe(`${f.home}/.local/bin:${f.work}/brew/bin:${f.env.PATH}`);
});
