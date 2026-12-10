// The tmux-attach picker, for tmux-attach (tmux's prefix + A) and
// kitty-tmux-attach (kitty's overlay): tmux sessions, this repo's worktrees
// and zoxide's directories in one fzf, then a switch to the one picked.
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fzfEnv } from "#fzf";
import { cwd } from "#cwd";
import { capture, goto, startServerFromHome, tmux, workmuxOpen } from "#tmux/session";
import { run as onTerminal } from "#terminal";

// Icons for differentiation (Nerd Fonts).
export const SESSION_ICON = "";
export const DIR_ICON = "\u{f024b}";
export const WORKTREE_ICON = "";

/**
 * Zoxide's frecency score below which a directory is left out of the picker.
 * Its list is ranked by that score, so this only trims the long tail; the
 * dropped ones are still reachable with `z`.
 */
const ZOXIDE_MIN_SCORE = 2;

const onPath = (cmd: string) => Bun.which(cmd, { PATH: process.env.PATH }) !== null;

/**
 * Sessions, most recently attached first (tmux's own timestamp), minus the
 * floating scratchpads and the bootstrap session; the current session stays,
 * as it's easy to forget you're already in it. Also every open session's
 * name, for hasSessionFor.
 */
async function collectSessions() {
  const lines = (await tmux("list-sessions", "-F", "#{session_last_attached} #S")).out.split("\n").filter(Boolean);
  const rows = lines.map((line) => ({ line, at: Number(line.split(" ")[0]) || 0, name: line.slice(line.indexOf(" ") + 1) }));
  // The pattern matches a space before the name because each line starts
  // with the timestamp.
  const sessions = rows
    .filter((row) => !/ (floating-|_bootstrap$)/.test(row.line))
    .sort((a, b) => b.at - a.at)
    .map((row) => `${SESSION_ICON} ${row.name}`);
  return { sessions, open: rows.map((row) => row.name) };
}

/**
 * workmux (nerdfont: true) prefixes session names with a glyph, so a match is
 * the exact name or a " <name>" suffix.
 */
const hasSessionFor = (target: string, open: string[]) => open.some((name) => name === target || name.endsWith(` ${target}`));

/**
 * zoxide directories, minus any whose session already exists (selecting one
 * would just switch to that session anyway; see determineTarget). Ranked by
 * zoxide's frecency, most frecent first, and cut at ZOXIDE_MIN_SCORE.
 */
async function collectDirs(open: string[]) {
  if (!onPath("zoxide")) return [];
  const dirs = [];
  for (const line of (await capture(["zoxide", "query", "-ls"])).out.split("\n")) {
    const m = line.match(/^\s*(\S+) (.*)$/);
    if (!m || !(Number(m[1]) >= ZOXIDE_MIN_SCORE)) continue;
    const dir = m[2];
    if (!hasSessionFor(sessionName(dir), open)) dirs.push(`${DIR_ICON} ${dir}`);
  }
  return dirs;
}

/** A directory's session name: its basename, with the spaces and dots that annoy tmux made underscores. */
const sessionName = (dir: string) => basename(dir).replace(/[ .]/g, "_");

/**
 * `git worktree list --porcelain` for the repo the cwd is in. From workmux's
 * default worktree folder (<repo>__worktrees, beside the repo) the cwd isn't
 * in any repo, so ask one of the worktrees inside it: they all belong to the
 * same repo. Other folders outside a repo give nothing.
 */
async function repoWorktrees() {
  const { out } = await capture(["git", "worktree", "list", "--porcelain"]);
  const here = cwd();
  if (out || !here.endsWith("__worktrees")) return out;
  for (const child of readdirSync(here).sort()) {
    if (child.startsWith(".")) continue;
    try {
      if (!statSync(`${here}/${child}`).isDirectory()) continue;
    } catch {
      continue;
    }
    const list = (await capture(["git", "-C", `${here}/${child}`, "worktree", "list", "--porcelain"])).out;
    if (list) return list;
  }
  return "";
}

/**
 * This repo's worktrees, read from git (fast; `workmux list` is slow). Entries
 * show as "<project> <handle>", matching the session name workmux's
 * window_prefix produces. Skips worktrees with an existing session (shown as
 * a session instead), and everything inside the floating scratchpad.
 */
async function collectWorktrees(current: string, open: string[]) {
  if (current.startsWith("floating-")) return [];
  if (!onPath("workmux") || !onPath("git")) return [];

  const list = await repoWorktrees();
  const first = list.split("\n").find((line) => line.startsWith("worktree "));
  const project = first ? basename(first.slice("worktree ".length)) : "";
  const worktrees = [];
  let path = "";
  let bare = false;
  for (const line of list.split("\n")) {
    if (line.startsWith("worktree ")) [path, bare] = [line.slice("worktree ".length), false];
    else if (line === "bare") bare = true;
    else if (line.startsWith("branch ") && !bare) {
      const handle = basename(path);
      if (!hasSessionFor(handle, open)) worktrees.push(`${WORKTREE_ICON} ${project ? `${project} ` : ""}${handle}`);
    }
  }
  return worktrees;
}

/**
 * A dim horizontal rule, drawn only when there's something both above and
 * below it: between the sessions block and everything after it, and between
 * worktrees and the zoxide dirs. fzf has no native section-header support for
 * the middle of a list (--header-lines only pins lines at the very top), so
 * this is a plain content line, kept out of reach two ways: pick's enter
 * binding rejects it outright (Enter does nothing, the picker stays open;
 * verified against a real fzf-tmux popup), and attach no-ops if the choice
 * ends up being it anyway (belt and suspenders).
 */
function divider(above: string[], below: string[]) {
  if (!above.length || !below.length) return [];
  const width = process.stdout.columns || process.stderr.columns || Number(process.env.COLUMNS) || 80;
  return [`\x1b[2m${"─".repeat(width)}\x1b[0m`];
}

/**
 * Ctrl-j/Ctrl-k move to the start of the next/previous section (sessions,
 * worktrees, dirs) instead of scrolling line by line: a divider alone doesn't
 * help once a section has more than a couple of items. Vim-style (j down, k
 * up); this also sidesteps Option/Alt, unreliable in terminals on macOS (its
 * default role is composing special characters): tried first, dropped for
 * that reason. Overrides fzf's default down/up bindings on ctrl-j/ctrl-k, a
 * deliberate trade for keys that actually work; plain arrow keys still move
 * one line at a time.
 *
 * Built as fzf `transform` bindings rather than a fixed pos(N): each press
 * needs the CURRENT cursor position ({n}, 0-indexed, unlike pos()'s 1-indexed
 * target) to decide which section is next/previous relative to wherever the
 * cursor already is. Both always land in a DIFFERENT section than the current
 * one: "previous" first works out which section the cursor is actually in
 * (largest start <= cur), then looks for a start before THAT, not just before
 * cur; otherwise pressing it from the middle of a section would land back on
 * that same section's start instead of the one before it. Both wrap around at
 * either end.
 */
function sectionBinds(sessions: string[], worktrees: string[], dirs: string[]) {
  const div1 = sessions.length && worktrees.length + dirs.length ? 1 : 0;
  const div2 = worktrees.length && dirs.length ? 1 : 0;
  const starts = [];
  let pos = 0;
  if (sessions.length) starts.push(pos + 1);
  pos += sessions.length + div1;
  if (worktrees.length) starts.push(pos + 1);
  pos += worktrees.length + div2;
  if (dirs.length) starts.push(pos + 1);

  if (starts.length < 2) return []; // nothing to move between

  const all = starts.join(" ");
  const first = starts[0];
  const last = starts[starts.length - 1];
  // pos($s) has to be quoted: sh (what fzf runs transform commands under, not
  // bash) parses a bare word immediately followed by "(" as an attempt at a
  // function definition and fails with a syntax error on whatever's inside
  // the parens; that is what once silently broke every jump.
  return [
    `ctrl-j:transform:for s in ${all}; do if (( s > {n} + 1 )); then echo "pos($s)"; exit; fi; done; echo "pos(${first})"`,
    `ctrl-k:transform:my=; for s in ${all}; do if (( s <= {n} + 1 )); then my=$s; fi; done; p=${last}; for s in ${all}; do if (( s < my )); then p=$s; fi; done; echo "pos($p)"`,
  ];
}

/**
 * The line picked, "" for none. A full-screen fzf-tmux popup, like kitty's
 * overlay and the workmux dashboard's (tmux.conf's prefix + W); plain fzf
 * when inline. Order: sessions, divider, worktrees, divider, then the long
 * zoxide list. The dividers are the only lines containing '─', so
 * enter:transform picks accept or ignore on that, whichever one it is.
 */
async function pick(sessions: string[], worktrees: string[], dirs: string[], inline: boolean) {
  const lines = [...sessions, ...divider(sessions, [...worktrees, ...dirs]), ...worktrees, ...divider(worktrees, dirs), ...dirs];
  // Inline is kitty-tmux-attach's, which runs this in a kitty overlay outside
  // tmux: fzf-tmux would open its own popup on the attached client instead of
  // drawing in the overlay.
  const picker = inline ? ["fzf"] : ["fzf-tmux", "-p", "100%,100%"];
  const args = [
    ...picker,
    "--reverse",
    "--bind",
    "enter:transform:if [[ {} == *─* ]]; then echo ignore; else echo accept; fi",
    ...sectionBinds(sessions, worktrees, dirs).flatMap((bind) => ["--bind", bind]),
    "--header",
    "ctrl-j/ctrl-k next/previous section",
  ];
  // Started from kitty's overlay or tmux's run-shell, neither of which has an
  // interactive shell's environment, so FZF_DEFAULT_OPTS comes from theme.sh;
  // fzf-tmux forwards it into the popup it opens.
  const env = await fzfEnv();
  const proc = Bun.spawn([Bun.which(picker[0], { PATH: process.env.PATH }) ?? picker[0], ...args.slice(1)], {
    env,
    stdin: new Blob([lines.length ? `${lines.join("\n")}\n` : ""]),
    stdout: "pipe",
    stderr: "inherit",
  });
  const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  return out.replace(/\n+$/, "");
}

const firstFile = (...candidates: string[]) => candidates.find((file) => existsSync(file) && statSync(file).isFile());

/**
 * The session a choice goes to, creating one for a directory picked that has
 * none yet; a worktree picked is opened instead, and its exit code returned.
 */
async function determineTarget(choice: string): Promise<{ target: string } | { code: number }> {
  const space = choice.indexOf(" ");
  const icon = choice.slice(0, space);
  const value = choice.slice(space + 1);

  // The last word is the handle. workmuxOpen (shared with tmux-workmux-open
  // and the workmux wrapper's workmux-run) handles the -s and inside-vs-outside-tmux details.
  if (icon === WORKTREE_ICON) return { code: await workmuxOpen([value.split(" ").pop()!]) };
  if (icon === SESSION_ICON) return { target: value };

  const target = sessionName(value);
  if ((await tmux("has-session", "-t", target)).code === 0) return { target };

  const home = process.env.HOME;
  const layout = firstFile(`${value}/.tmuxinator.yml`, `${value}/.tmuxinator.yaml`);
  const named = firstFile(`${home}/.config/tmuxinator/${target}.yml`, `${home}/.config/tmuxinator/${target}.yaml`);
  let started = false;
  if (onPath("tmuxinator") && (layout || named)) {
    const flags = ["--no-attach", "--suppress-tmux-version-warning", "--name", target];
    const argv = layout ? ["tmuxinator", "start", "--project-config", layout, ...flags] : ["tmuxinator", "start", target, ...flags];
    started = (await onTerminal(argv)) === 0;
  }
  if (!started && (await tmux("has-session", "-t", target)).code !== 0) await tmux("new-session", "-ds", target, "-c", value);
  return { target };
}

/**
 * The picker, listing dir's repo's worktrees (the caller passes the active
 * pane's directory, or its own), then a switch to what's picked. inline draws
 * plain fzf on this terminal instead of fzf-tmux's popup. Returns the exit
 * code: 0 when nothing is picked.
 */
export async function attach(dir: string | undefined, { inline = false }: { inline?: boolean } = {}) {
  await startServerFromHome();

  // cd to dir so `git worktree list` reads the right repo.
  if (dir && existsSync(dir) && statSync(dir).isDirectory()) {
    const abs = resolve(cwd(), dir);
    process.chdir(abs);
    process.env.PWD = abs;
  }

  const current = process.env.TMUX ? (await tmux("display-message", "-p", "#S")).out : "";
  const { sessions, open } = await collectSessions();
  const dirs = await collectDirs(open);
  const worktrees = await collectWorktrees(current, open);

  const choice = await pick(sessions, worktrees, dirs, inline);
  if (!choice || choice.includes("─")) return 0; // nothing, or the divider: a harmless no-op

  const picked = await determineTarget(choice);
  if ("code" in picked) return picked.code;

  // goto is popup-aware: it attaches when outside tmux, and moves the outer
  // client and closes the popup when run from inside a floating scratchpad.
  return goto(picked.target);
}
