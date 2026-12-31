// Lists spaces, sessions, worktrees and folders for Herdr's attach mod and opens
// the selected entry. Herdr's window has to be open.
//
//   herdr-attach list [--cwd <dir>]
//       JSON, in the picker's order: the open spaces (the sidebar's order), then
//       bench's saved sessions whose space isn't open (none without bench), then
//       the worktrees of the repo <dir> is in that have no space, then zoxide's
//       directories (score 2 or more) that no space or worktree already is. Each
//       entry: { kind: "space" | "session" | "worktree" | "dir", label, detail,
//       value, current }; `current` marks the space shown.
//   herdr-attach open <kind> <value>
//       space: shows it. The rest are `bench session open`, which shows a space
//       that's open and makes one that isn't: session (<home>/<topic>): the
//       saved session. worktree: its space, with its repo's layout. dir: the
//       space of that name.
// BENCH_BIN names another bench.
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { showSpace, spaces, type Space } from "#herdr";

const KINDS = ["space", "session", "worktree", "dir"] as const;
export type Entry = { kind: (typeof KINDS)[number]; label: string; detail: string; value: string; current: boolean };

const USAGE = "usage: herdr-attach list [--cwd <dir>] | open (space|session|worktree|dir) <value>";
const BENCH = process.env.BENCH_BIN || "bench";

/** zoxide's frecency score below which a directory is left out; its list is ranked, so this only trims the tail. */
const ZOXIDE_MIN_SCORE = 2;

const out = (argv: string[]) => {
  const p = Bun.spawnSync(argv, { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  return p.exitCode === 0 ? p.stdout.toString() : "";
};
const onPath = (cmd: string) => Bun.which(cmd, { PATH: process.env.PATH }) !== null;

/** The worktrees of the repo `dir` is in (git's list; `workmux list` is slow): { path, handle, project }, the bare repo and detached ones left out. */
export function worktreesOf(dir: string): { path: string; handle: string; project: string }[] {
  const list = out(["git", "-C", dir, "worktree", "list", "--porcelain"]);
  const first = list.split("\n").find((line) => line.startsWith("worktree "));
  const project = first ? basename(first.slice("worktree ".length)) : "";
  const found: { path: string; handle: string; project: string }[] = [];
  let path = "";
  let bare = false;
  for (const line of list.split("\n")) {
    if (line.startsWith("worktree ")) [path, bare] = [line.slice("worktree ".length), false];
    else if (line === "bare") bare = true;
    else if (line.startsWith("branch ") && !bare) found.push({ path, handle: basename(path), project });
  }
  return found;
}

/** zoxide's directories, most frecent first, cut at ZOXIDE_MIN_SCORE; none without zoxide. */
export function zoxideDirs(): string[] {
  if (!onPath("zoxide")) return [];
  const dirs: string[] = [];
  for (const line of out(["zoxide", "query", "-ls"]).split("\n")) {
    const m = line.match(/^\s*(\S+) (.*)$/);
    if (m && Number(m[1]) >= ZOXIDE_MIN_SCORE) dirs.push(m[2]!);
  }
  return dirs;
}

/** The part of a `bench session list --json` session the picker needs. */
type Session = { id: string; home_repo: { reading_cwd: string }; space: { space_id: string } | null };

/** bench's saved sessions; none without bench, or when it fails. It exits 1 when it can't read one, and still lists the others. */
function savedSessions(): Session[] {
  if (!onPath(BENCH)) return [];
  const p = Bun.spawnSync([BENCH, "session", "list", "--json"], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  try {
    return JSON.parse(p.stdout.toString()).data?.sessions ?? [];
  } catch {
    return [];
  }
}

/** The picker's entries for a terminal in `cwd` (see the header). */
export function entries(cwd: string | undefined, open: Space[] = spaces()): Entry[] {
  const folders = new Set(open.map((s) => s.folder).filter((f): f is string => Boolean(f)));
  const names = new Set(open.map((s) => s.name));
  const result: Entry[] = open.map((s) => ({ kind: "space", label: s.name, detail: s.folder ?? "", value: s.id, current: Boolean(s.active) }));
  const openIds = new Set(open.map((s) => s.id));
  for (const s of savedSessions()) {
    if (s.space && openIds.has(s.space.space_id)) continue;
    result.push({ kind: "session", label: s.id, detail: s.home_repo.reading_cwd, value: s.id, current: false });
  }
  const taken = new Set(folders);
  if (cwd) {
    for (const w of worktreesOf(cwd)) {
      const label = `${w.project} ${w.handle}`.trim();
      if (names.has(label) || folders.has(w.path)) continue;
      taken.add(w.path);
      result.push({ kind: "worktree", label, detail: w.path, value: w.path, current: false });
    }
  }
  for (const dir of zoxideDirs()) {
    if (taken.has(dir) || names.has(basename(dir))) continue;
    result.push({ kind: "dir", label: basename(dir), detail: dir, value: dir, current: false });
  }
  return result;
}

/** Runs `bench session open`; throws with what it printed when it fails. */
function benchOpen(args: string[], cwd?: string) {
  if (!onPath(BENCH)) throw new Error(`${BENCH} isn't on PATH: install it with the bench loadout (loadout script install bench-install)`);
  const p = Bun.spawnSync([BENCH, "session", "open", ...args], { cwd, env: process.env, stdin: "ignore", stdout: "ignore", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString().trim() || `bench session open exited ${p.exitCode}`);
}

/** What picking an entry does (see the header). */
export function open(kind: string, value: string) {
  if (kind === "space") {
    if (!spaces().some((s) => s.id === value)) throw new Error(`no Herdr space ${value}`);
    showSpace(value);
  } else if (kind === "session") {
    const [home, topic, ...rest] = value.split("/");
    if (!home || !topic || rest.length) throw new Error(`'${value}' isn't a session: <home>/<topic>`);
    benchOpen([topic, "--home", home]);
  } else if (kind === "worktree") {
    const dir = value.replace(/\/+$/, "");
    if (!existsSync(dir)) throw new Error(`${dir} doesn't exist`);
    // From inside, bench takes a linked worktree without a name, which could also be another one's branch.
    // A normal clone's main worktree, git's first, needs its name.
    const main = out(["git", "-C", dir, "worktree", "list", "--porcelain"]).startsWith(`worktree ${dir}\n`);
    benchOpen(main ? [basename(dir)] : [], dir);
  } else if (kind === "dir") {
    benchOpen(["--cwd", value]);
  } else throw new Error(USAGE);
}

async function main(sub: string | undefined, args: string[]) {
  if (sub === "list") {
    const cwd = args[0] === "--cwd" ? args[1] : undefined;
    if ((args.length && args[0] !== "--cwd") || (args[0] === "--cwd" && (!cwd || args.length > 2))) throw new Error(USAGE);
    console.log(JSON.stringify(entries(cwd)));
    return 0;
  }
  if (sub === "open" && args.length === 2 && (KINDS as readonly string[]).includes(args[0]!)) {
    open(args[0]!, args[1]!);
    return 0;
  }
  throw new Error(USAGE);
}

if (import.meta.main) {
  process.env.PATH = `${process.env.HOME}/.local/bin:${process.env.PATH}`;
  try {
    process.exit(await main(process.argv[2], process.argv.slice(3)));
  } catch (error) {
    process.stderr.write(`herdr-attach: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
