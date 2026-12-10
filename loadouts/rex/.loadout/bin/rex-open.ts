// What Rex's "Open Project…" (~/.config/rex/project.lua) lists and opens:
// the worktrees of a repo and zoxide's directories, each as its own session.
//
//   rex-open list <cwd>       candidates, one per line, by tabs: kind (worktree
//                             or dir), path, the session's label, a subtitle
//   rex-open worktree <path>  the worktree's workmux session
//   rex-open dir <path>       the directory's session, made if it has none
//
// `list` runs from the Rex server, which has no shell's PATH and no rex on it;
// the other two run in a Rex terminal. A directory with a tmuxinator layout (its
// own .tmuxinator.yml, or ~/.config/tmuxinator/<label>.yml, the ones tmux-attach
// uses) gets that layout's windows as tabs. Only what those use is read: root,
// and each window's command or root.
import { existsSync, readdirSync, statSync } from "node:fs";

const HOME = process.env.HOME!;

// zoxide's frecency score below which a directory is left out, as tmux-attach.
const ZOXIDE_MIN_SCORE = 2;

type Stream = "pipe" | "inherit" | "ignore";

/** argv run to its end; its exit code and, piped, its output. */
function run(argv: string[], { stdout = "pipe", stderr = "inherit" }: { stdout?: Stream; stderr?: Stream } = {}) {
  const proc = Bun.spawnSync(argv, { env: process.env, stdin: "inherit", stdout, stderr });
  return { ok: proc.exitCode === 0, code: proc.exitCode ?? 1, out: stdout === "pipe" ? (proc.stdout?.toString() ?? "") : "" };
}

/** A command's JSON answer; throws, saying which, when it fails or isn't JSON. */
function json(argv: string[]): any {
  const out = run(argv);
  if (!out.ok) throw new Error(`${argv.slice(0, 2).join(" ")} failed (exit ${out.code})`);
  return JSON.parse(out.out);
}

// A directory's session label: its name, as tmux-attach's session names.
const labelFor = (path: string) => (path.split("/").pop() ?? "").replace(/[ .]/g, "_");

/** git worktree list --porcelain of dir, "" when it's in no repo. */
const worktreeList = (dir: string) => run(["git", "-C", dir, "worktree", "list", "--porcelain"], { stderr: "ignore" }).out;

// The worktrees of the repo <cwd> is in. workmux's <repo>__worktrees folder is in
// none, so ask a worktree inside it. The label is workmux's, "<project> <name>".
function listWorktrees(cwd: string) {
  let out = worktreeList(cwd);
  if (!out && cwd.endsWith("__worktrees") && existsSync(cwd)) {
    for (const child of readdirSync(cwd).sort()) {
      const dir = `${cwd}/${child}`;
      if (child.startsWith(".") || !statSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
      out = worktreeList(dir);
      if (out) break;
    }
  }
  if (!out) return [];
  const lines = out.split("\n");
  const project = (lines.find((l) => l.startsWith("worktree "))?.slice(9) ?? "").split("/").pop();
  const rows = [];
  let path = "";
  for (const line of lines) {
    if (line.startsWith("worktree ")) path = line.slice(9);
    else if (line.startsWith("branch ")) rows.push(`worktree\t${path}\t${project} ${path.split("/").pop()}\t${path}`);
  }
  return rows;
}

function listDirs() {
  const zoxide = Bun.which("zoxide", { PATH: process.env.PATH });
  if (!zoxide) return [];
  const rows = [];
  for (const line of run([zoxide, "query", "-ls"], { stderr: "ignore" }).out.split("\n")) {
    const m = line.match(/^\s*(\S+) (.*)$/);
    if (m && Number(m[1]) >= ZOXIDE_MIN_SCORE) rows.push(`dir\t${m[2]}\t${labelFor(m[2]!)}\t${m[2]}`);
  }
  return rows;
}

// A path as a layout writes it, with ~ for the home folder.
const expandHome = (path: string) => (path.startsWith("~") ? HOME + path.slice(1) : path);

// The directory's layout file, if it has one.
function layoutFor(path: string, label: string) {
  return [`${path}/.tmuxinator.yml`, `${path}/.tmuxinator.yaml`, `${HOME}/.config/tmuxinator/${label}.yml`, `${HOME}/.config/tmuxinator/${label}.yaml`].find(
    (file) => statSync(file, { throwIfNoEntry: false })?.isFile(),
  );
}

// The id of the open session labelled <label>, if any.
function sessionId(label: string): string | undefined {
  const sessions: { label?: string; session_id?: string }[] = json(["rex", "ls", "--json"]).sessions ?? [];
  return sessions.find((s) => s.label === label)?.session_id || undefined;
}

/** The session id in rex's JSON answer; throws when there's none. */
function newId(argv: string[]): string {
  const id = json(argv).session_id;
  if (typeof id !== "string" || !id) throw new Error(`${argv.slice(0, 2).join(" ")} gave no session id`);
  return id;
}

// Makes <path>'s session and returns its id: one tab, or the layout's.
async function newSession(path: string, label: string) {
  const file = layoutFor(path, label);
  const layout: any = file ? (Bun.YAML.parse(await Bun.file(file).text()) ?? {}) : {};
  const windows: unknown[] = Array.isArray(layout.windows) ? layout.windows : [];
  if (windows.length === 0) return newId(["rex", "new", label, "-c", path, "--json"]);
  const root = typeof layout.root === "string" ? expandHome(layout.root) : "";
  let id = "";
  for (const [i, window] of windows.entries()) {
    // A window is "name: command", "name:" or "name: {root: …}".
    const [name, value] = Object.entries(window ?? {})[0] ?? ["", undefined];
    const command = typeof value === "string" ? value : "";
    const windowRoot = value && typeof value === "object" && typeof value.root === "string" ? expandHome(value.root) : "";
    const args = ["-c", windowRoot || root || path];
    // The tab outlives its command, as a tmuxinator window does. --interactive:
    // the command gets what a shell has, from zshrc.
    const runArgs = command ? ["--", "zsh", "-c", `${command}; exec ${process.env.SHELL || "zsh"}`] : [];
    if (command) args.push("--interactive");
    if (i === 0) {
      id = newId(["rex", "new", label, "--window", name, ...args, "--json", ...runArgs]);
    } else {
      const made = run(["rex", "window", "new", "-s", id, name, ...args, "--focus=false", ...runArgs], { stdout: "ignore" });
      if (!made.ok) throw new Error(`rex window new failed (exit ${made.code})`);
    }
  }
  return id;
}

// The session switcher's key: the Mac app's, or rex-rune's on Linux.
const switchKey = () => (process.platform === "darwin" ? "cmd+k" : "ctrl+k");

// Shows <path>'s session. Switching what the app shows needs Rex's Remote Control.
async function openDir(path: string) {
  const label = labelFor(path);
  const id = sessionId(label) ?? (await newSession(path, label));
  if (!run(["rex", "do", "session.select", `session_id=${id}`], { stdout: "ignore", stderr: "ignore" }).ok) {
    process.stderr.write(`rex-open: '${label}' is open: switch to it with ${switchKey()} (switching from here needs Remote Control)\n`);
    return 1;
  }
  return 0;
}

// workmux finds a project's .workmux.yaml from the cwd upward, so a worktree's
// own file is passed with --config, as tmux-workmux-open does.
function openWorktree(path: string) {
  const config = existsSync(`${path}/.workmux.yaml`) ? ["--config", `${path}/.workmux.yaml`] : [];
  const workmux = Bun.which("workmux", { PATH: process.env.PATH });
  if (!workmux) throw new Error("workmux isn't on PATH");
  return Bun.spawnSync([workmux, "open", "-s", ...config, path.split("/").pop()!], {
    cwd: path,
    env: { ...process.env, WORKMUX_BACKEND: "rex", PWD: path },
    stdio: ["inherit", "inherit", "inherit"],
  }).exitCode;
}

async function main(sub: string | undefined, arg: string) {
  switch (sub) {
    case "list":
      for (const row of [...listWorktrees(arg), ...listDirs()]) console.log(row);
      return 0;
    case "dir":
      return openDir(arg);
    case "worktree":
      return openWorktree(arg);
    default:
      process.stderr.write("usage: rex-open list <cwd> | dir <path> | worktree <path>\n");
      return 2;
  }
}

if (import.meta.main) {
  const [sub, arg = ""] = process.argv.slice(2);
  let status: number;
  try {
    const brew = run(["sh", "-c", '. "$1" && printf %s "$BREW_PREFIX"', "sh", `${HOME}/.local/lib/brew-prefix.sh`]);
    if (!brew.ok) throw new Error(`${HOME}/.local/lib/brew-prefix.sh failed (exit ${brew.code})`);
    process.env.PATH = `${HOME}/.local/bin:${brew.out}/bin:${process.env.PATH}`;
    status = await main(sub, arg);
  } catch (error) {
    process.stderr.write(`rex-open: ${error instanceof Error ? error.message : String(error)}\n`);
    status = 1;
  }
  // In the floating terminal Rex opens it in, a failure stays on screen.
  if (status !== 0 && process.stdin.isTTY && sub !== "list") {
    process.stderr.write("press enter to close ");
    for await (const _ of console) break;
  }
  process.exit(status);
}
