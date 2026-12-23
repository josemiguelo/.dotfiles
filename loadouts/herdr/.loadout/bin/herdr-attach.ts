// The Herdr counterpart of tmux-attach's picker: what the `attach` mod
// (home/private_dot_config/herdr-app/mods/attach) lists, and what it does with
// the entry picked. Herdr's window has to be open.
//
//   herdr-attach list [--cwd <dir>]
//       JSON, in the picker's order: the open spaces (the sidebar's order), then
//       the worktrees of the repo <dir> is in that have no space, then zoxide's
//       directories (score 2 or more) that no space or worktree already is. Each
//       entry: { kind: "space" | "worktree" | "dir", label, detail, value,
//       current }; `current` marks the space shown.
//   herdr-attach open <kind> <value>
//       space: shows it. worktree: its space, made as `herdr-open worktree` does,
//       shown. dir: the space of that name, or a new one with a shell in it.
import { basename } from "node:path";
import { newSpace, openWorktree, select, showSpace, spaceNamed, spaces, type Space } from "#herdr";

export type Entry = { kind: "space" | "worktree" | "dir"; label: string; detail: string; value: string; current: boolean };

const KINDS = ["space", "worktree", "dir"] as const;
const USAGE = "usage: herdr-attach list [--cwd <dir>] | open (space|worktree|dir) <value>";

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

/** The picker's entries for a terminal in `cwd` (see the header). */
export function entries(cwd: string | undefined, open: Space[] = spaces()): Entry[] {
  const folders = new Set(open.map((s) => s.folder).filter((f): f is string => Boolean(f)));
  const names = new Set(open.map((s) => s.name));
  const result: Entry[] = open.map((s) => ({ kind: "space", label: s.name, detail: s.folder ?? "", value: s.id, current: Boolean(s.active) }));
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

/** What picking an entry does (see the header). */
export async function open(kind: string, value: string) {
  if (kind === "space") {
    if (!spaces().some((s) => s.id === value)) throw new Error(`no Herdr space ${value}`);
    showSpace(value);
  } else if (kind === "worktree") {
    await openWorktree(value.replace(/\/+$/, ""), { show: true });
  } else if (kind === "dir") {
    const dir = value.replace(/\/+$/, "");
    const label = basename(dir);
    const existing = spaceNamed(label);
    if (existing) showSpace(existing);
    else {
      const made = newSpace(label, dir, [{ name: "shell", focus: true }], true);
      select(made.space, made.focused);
    }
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
    await open(args[0]!, args[1]!);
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
