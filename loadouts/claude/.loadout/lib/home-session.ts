// startHomeSession(home, command, prefix, args), for its launchers:
//   <command> [-a agy|claude|codex] [-p prompt] [name]
//   <command> --list
//   <command> --drop [--force] <name>
//   <command> --finish <name>
//   <command> -h | --help
//
// The mechanics of a home repo's sessions, shared by its launchers and knowing
// nothing of what any home is about: ~/Repos/gh/josemiguelo/<home> (a bare
// clone, as bare-repos makes it), whose AGENTS.md and agent settings say what a
// session knows and may do. Each launcher names its home, itself (named
// in every message) and the prefix of the variables its home's docs read:
// start-dotfiles-change (loadout-hq, LOADOUT_HQ) and start-t2-change
// (omarchy-t2-hq, T2_HQ), separate projects that only share this.
//
// [-a agent] [-p prompt] [name]: a session named <name> whose agent works
// from its own worktree of the home repo (<home>/all_worktrees/<name>, branch
// <name>). A new session's worktree is made from origin/<default>, fetched first, so it starts
// from the docs as pushed; run again, it's the same worktree (put back on its
// branch if only the branch is left), never fetched again. The branch tracks
// nothing: a push names it. When the session changes the home repo, that
// worktree is the feature's.
// One window (a Rex or Herdr tab), `agent`, running the agent: a Herdr space in
// a Herdr terminal (#mux's rule), a Rex session in a Rex terminal that isn't
// running tmux, a tmux one anywhere else. The agent gets <prefix>_SESSION (the
// name) and <prefix>_MUX (tmux, rex or herdr), which the home's AGENTS.md
// reads. A Herdr session is a space named <name> in the worktree's folder; one
// of that name in another folder is refused, as for tmux. Run again with the same name, it goes back to that session.
// -p is the agent's first message; for a session already open, it's pasted into
// the agent window, only while its agent is what runs there.
// -a (--agent) is a new session's agent: agy (Antigravity CLI) without it, or
// claude or codex. A session keeps the one it started with: run again, no -a is needed,
// and another one's is refused.
//
// Without a name, it asks for one on the terminal (gum input). An empty answer
// or Ctrl-C opens nothing, and isn't a failure. With no terminal to ask on (a
// script), no name is the usage error.
//
// Once its conversation was started, a new session of the same name (the old
// one closed, the server restarted) goes back to it. claude's is named: started
// with --name <name>, resumed with --resume <name>, wherever its worktree is
// (claude resolves a name across a repo's worktrees). agy and codex can't
// name one: agy --continue and codex resume --last take the latest conversation
// of the folder, the session's own worktree.
//
// agy and codex don't read .claude/settings.json: what they may do without
// asking, and never, is in the home too, and given to that session alone.
//   agy: .agents/permissions.json, {allow, ask?, deny}, merged with any global
//   permissions in ~/.gemini/antigravity-cli/settings.json (--settings replaces
//   the global permissions object rather than merging it).
//   codex: .codex/permissions.json, {filesystem}, what its sandbox may "write"
//   and, inside that, only "read" (a permission profile, -c). The rest is
//   codex's :workspace profile. It loads the home's .codex/rules by itself.
// Neither takes a * there, so in a path of theirs ~/ is $HOME and a folder named
// * is every one there is when the session opens. A home without the agent's file
// opens no session of that agent.
//
// --list: every session's worktree (the home's but the default branch's),
// whether its session is open, how many commits origin lacks (as last fetched:
// --list never fetches) and whether it has uncommitted changes.
// --drop <name>: what a session leaves in the home repo, for one that won't be
// finished: its worktree, its branch and its state files. Refused while the
// session is open (its agent runs in that folder) and, without --force, while it
// has uncommitted changes or commits origin lacks, which it lists. Its feature
// worktrees in the other repos stay: each repo drops a feature its way.
// --finish <name>: ends a finished session from inside or outside it. Refused
// while its worktree has uncommitted changes or commits origin lacks (never
// takes --force). Leaves the worktree first, removes the worktree, its branch
// and its state files, then closes only that session's tmux session, Rex
// session or Herdr space.
//
// What a session keeps lives in ~/.local/state/<home>, never in the home repo
// itself: <name>.agy, .claude or .codex, that its conversation was started, and
// with which agent; <name>.rex-session, a Rex session's id (Rex's labels aren't
// unique); <name>.agy-settings.json or .codex-permissions,
// the agent's permissions, written each time it starts; and <name>.prompt, the first message. A tmux session's name is shared by every home: a session of that
// name in another folder is refused, so names stay unique across homes.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gum } from "#gum";
import { closeSpace, newSpace, select, spaceNamed, spaces } from "#herdr";
import { resolveMux } from "#mux";
import { ensureServer, goto } from "#tmux/session";

/** Where a stream goes: 2 sends stdout to stderr. */
type Stream = "pipe" | "inherit" | "ignore" | 2;

/** argv run to its end on this terminal's stdin; its exit code and, piped, its output with trailing newlines dropped. */
function run(argv: string[], { stdout = "pipe", stderr = "inherit" }: { stdout?: Stream; stderr?: Stream } = {}) {
  const proc = Bun.spawnSync(argv, { env: process.env, stdin: "inherit", stdout, stderr });
  const out = stdout === "pipe" ? (proc.stdout?.toString() ?? "").replace(/\n+$/, "") : "";
  return { ok: proc.exitCode === 0, code: proc.exitCode ?? 1, out };
}
const quiet = (argv: string[]) => run(argv, { stdout: "ignore", stderr: "ignore" }).ok;

/** A word as sh reads it back: bare when it's safe, else single-quoted. */
const shellQuote = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`);

/** Whether this terminal is a Herdr one by #mux's rule; one it can't classify isn't, and keeps the tmux and Rex paths. */
function inHerdr() {
  try {
    return resolveMux() === "herdr";
  } catch {
    return false;
  }
}

/** The agents a session can run, by the name of their command and process. */
const AGENTS = ["agy", "claude", "codex"] as const;
type Agent = (typeof AGENTS)[number];
const DEFAULT_AGENT: Agent = "agy";
/** The name codex's permissions have in a session. */
const CODEX_PROFILE = "home-session";
const isAgent = (name: string): name is Agent => (AGENTS as readonly string[]).includes(name);

// An agy rule on a path (`write_file(~/a/*/b)`) as agy reads it: absolute, one
// per folder its * stands for; any other rule as it is.
function expandRule(rule: string): string[] {
  const path = rule.match(/^(read_file|write_file)\((~\/.+)\)$/);
  return path ? expandPath(path[2]!).map((p) => `${path[1]}(${p})`) : [rule];
}

/** Deduplicated union preserving first-seen order. */
const mergeUnique = (first: string[], second: string[]) => [...new Set([...first, ...second])];

/** Global agy permissions from ~/.gemini/antigravity-cli/settings.json, or empty lists when absent. */
function readGlobalAgyPermissions(): { allow: string[]; ask: string[]; deny: string[] } {
  const file = `${process.env.HOME}/.gemini/antigravity-cli/settings.json`;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error: any) {
    if (error?.code === "ENOENT") return { allow: [], ask: [], deny: [] };
    throw error;
  }
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${file} is not a JSON object`);
  }
  const perms = (parsed as Record<string, unknown>).permissions;
  if (perms === undefined) return { allow: [], ask: [], deny: [] };
  if (typeof perms !== "object" || perms === null || Array.isArray(perms)) {
    throw new Error(`${file}: "permissions" is not an object`);
  }
  const list = (key: string): string[] => {
    const val = (perms as Record<string, unknown>)[key];
    if (val === undefined) return [];
    if (!Array.isArray(val) || val.some((item) => typeof item !== "string")) {
      throw new Error(`${file}: "permissions.${key}" is not an array of strings`);
    }
    return val as string[];
  };
  return { allow: list("allow"), ask: list("ask"), deny: list("deny") };
}

/** A path from ~/ as absolute ones: one per folder there is for each * in it. */
function expandPath(path: string): string[] {
  let paths = [process.env.HOME!];
  for (const part of path.replace(/^~\//, "").split("/"))
    paths = paths.flatMap((dir) =>
      part !== "*" ? [`${dir}/${part}`] : existsSync(dir) ? readdirSync(dir).sort().map((entry) => `${dir}/${entry}`) : [],
    );
  return paths;
}

/** One home's sessions; see the header. Its methods return the exit status. */
class Home {
  readonly bare: string;
  readonly state: string;
  /** The session's worktree, set once the name is known. */
  hq = "";
  /** The session's agent, set with it. */
  runs: Agent = DEFAULT_AGENT;

  constructor(
    readonly home: string,
    readonly cmd: string,
    readonly prefix: string,
  ) {
    this.bare = `${process.env.HOME}/Repos/gh/josemiguelo/${home}`;
    this.state = `${process.env.HOME}/.local/state/${home}`;
  }

  warn(message: string) {
    process.stderr.write(`${this.cmd}: ${message}\n`);
  }

  git(...args: string[]) {
    return run(["git", "-C", this.bare, ...args]);
  }
  hasBranch(name: string) {
    return quiet(["git", "-C", this.bare, "show-ref", "--verify", "--quiet", `refs/heads/${name}`]);
  }
  defaultBranch() {
    const head = run(["git", "-C", this.bare, "symbolic-ref", "--quiet", "--short", "HEAD"], { stderr: "ignore" });
    return head.ok ? head.out : undefined;
  }

  // The name names a tmux session, a file and a git branch: nothing tmux refuses
  // ('.', ':'), nothing a path splits on ('/'), no space, nothing git refuses.
  check(name: string) {
    if (!name) {
      this.warn(`usage: ${this.cmd} [-a ${AGENTS.join("|")}] [-p prompt] <name>`);
      return false;
    }
    if (/[.:/\s]/.test(name)) {
      this.warn(`'${name}': a name can't hold '.', ':', '/' or spaces`);
      return false;
    }
    if (!quiet(["git", "check-ref-format", "--branch", name])) {
      this.warn(`'${name}': not a name git takes for a branch`);
      return false;
    }
    if (run(["git", "-C", this.bare, "rev-parse", "--is-bare-repository"], { stderr: "ignore" }).out !== "true") {
      this.warn(`no bare clone of ${this.home} at ${this.bare} -- clone it first (loadout script run bare-repos)`);
      return false;
    }
    // The default branch's worktree is never a session's: finishing moves it.
    if (name === this.defaultBranch()) {
      this.warn(`'${name}' is ${this.home}'s default branch, never a session's -- pick another name`);
      return false;
    }
    mkdirSync(this.state, { recursive: true });
    return true;
  }

  // The session's worktree of the home repo, made when it's missing: on the branch
  // when it's left from before, else a new branch from origin/<default branch>,
  // fetched first. A fetch that fails opens nothing: the session would start from
  // docs older than the pushed ones. A worktree whose folder was deleted by hand
  // is still registered, which add refuses: prune forgets it first.
  worktree(name: string) {
    if (existsSync(this.hq)) return true;
    const branch = this.defaultBranch();
    if (branch === undefined) return false;
    this.git("worktree", "prune");
    if (this.hasBranch(name)) return this.git("worktree", "add", "--quiet", this.hq, name).ok;
    if (!this.git("fetch", "--quiet", "origin").ok) {
      this.warn(`can't fetch ${this.home}'s origin -- a new session's worktree starts from origin/${branch}`);
      return false;
    }
    return this.git("worktree", "add", "--quiet", "--no-track", "-b", name, this.hq, `origin/${branch}`).ok;
  }

  // The session's agent: the one its conversation was started with, else the
  // one asked for, else the default. Asking for another than its own is refused.
  pickAgent(name: string, asked: Agent | undefined) {
    const own = AGENTS.find((agent) => existsSync(`${this.state}/${name}.${agent}`));
    if (own && asked && asked !== own) {
      this.warn(`'${name}' is a session of ${own}'s, not ${asked}'s -- run it without -a, or pick another name`);
      return false;
    }
    this.runs = own ?? asked ?? DEFAULT_AGENT;
    return true;
  }

  // What the agent window runs: the agent, told its session and multiplexer, in
  // the session's conversation (a new one the first time), with <prompt> as
  // its next message. The prompt goes through a file: no quoting survives two
  // shells intact. The window outlives the agent: quitting it leaves a shell in
  // its worktree of the home repo.
  agent(name: string, mux: string, prompt: string) {
    const started = `${this.state}/${name}.${this.runs}`;
    const resumes = existsSync(started);
    if (!resumes) writeFileSync(started, "");
    let agent: string;
    if (this.runs === "claude") agent = `claude ${resumes ? "--resume" : "--name"} ${name}`;
    else if (this.runs === "agy") agent = `agy --settings ${shellQuote(this.permissionsFile(name))}${resumes ? " --continue" : ""}`;
    else
      agent =
        `codex${resumes ? " resume --last" : ""} -c default_permissions=${CODEX_PROFILE}` +
        ` -c "$(cat ${shellQuote(this.permissionsFile(name))})"`;
    if (prompt) {
      const file = `${this.state}/${name}.prompt`;
      writeFileSync(file, `${prompt}\n`);
      // agy's own -p prints an answer and exits; -i stays in the conversation.
      agent = `${agent}${this.runs === "agy" ? " -i" : ""} "$(cat ${shellQuote(file)})"`;
    }
    return `${this.prefix}_SESSION=${name} ${this.prefix}_MUX=${mux} ${agent}; exec ${process.env.SHELL || "zsh"}`;
  }

  // The session's worktree, and what its agent needs from it: all there is to
  // have before its window opens.
  ready(name: string) {
    return this.worktree(name) && this.permissions(name);
  }

  // The agent's permissions for this session, from its worktree; see the header.
  // claude reads its own.
  permissions(name: string) {
    if (this.runs === "claude") return true;
    const file = `${this.hq}/${this.runs === "agy" ? ".agents" : ".codex"}/permissions.json`;
    try {
      const rules = JSON.parse(readFileSync(file, "utf8"));
      if (this.runs === "agy") {
        const global = readGlobalAgyPermissions();
        const { allow, ask, deny } = rules as { allow: string[]; ask?: string[]; deny: string[] };
        const permissions: Record<string, string[]> = {
          allow: mergeUnique(global.allow, allow.flatMap(expandRule)),
          deny: mergeUnique(global.deny, deny.flatMap(expandRule)),
        };
        const mergedAsk = mergeUnique(global.ask, (ask ?? []).flatMap(expandRule));
        if (mergedAsk.length > 0) permissions.ask = mergedAsk;
        writeFileSync(this.permissionsFile(name), `${JSON.stringify({ permissions }, null, 2)}\n`);
      } else {
        // A TOML inline table; JSON's strings are TOML's.
        const { filesystem } = rules as { filesystem: Record<string, "read" | "write"> };
        const paths = Object.entries(filesystem).flatMap(([path, access]) =>
          expandPath(path).map((p) => `${JSON.stringify(p)} = ${JSON.stringify(access)}`),
        );
        writeFileSync(
          this.permissionsFile(name),
          `permissions.${CODEX_PROFILE}={ extends = ":workspace", filesystem = { ${paths.join(", ")} } }\n`,
        );
      }
      return true;
    } catch (error) {
      this.warn(`can't give ${this.runs} its permissions from ${file}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }
  permissionsFile(name: string) {
    return `${this.state}/${name}.${this.runs === "agy" ? "agy-settings.json" : "codex-permissions"}`;
  }

  tmuxHas(name: string) {
    return quiet(["tmux", "has-session", "-t", `=${name}`]);
  }

  // A tmux session of that name is another one's: it doesn't run in its worktree.
  taken(name: string) {
    return this.tmuxHas(name) && run(["tmux", "display-message", "-p", "-t", `=${name}:`, "#{session_path}"]).out !== this.hq;
  }

  // The session, its one window running the agent in its worktree of the home repo.
  async open(name: string, prompt: string) {
    // A server started from a folder keeps it as its own cwd for life: start it
    // from $HOME, as tmux-ensure-server does.
    await ensureServer();
    return run(["tmux", "new-session", "-d", "-s", name, "-n", "agent", "-c", this.hq, this.agent(name, "tmux", prompt)], {
      stdout: "inherit",
    }).ok;
  }

  // Pastes the prompt into an open session's agent window and submits it.
  // Pasted, not typed: a typed newline would submit each line on its own. Into a
  // shell it would run as a command, so only while the agent runs there -- asked of
  // the pane's processes, not #{pane_current_command}: the session starts it
  // from `sh -c`, which has no job control, so tmux names the shell.
  send(name: string, prompt: string) {
    const window = `=${name}:agent`;
    const pane = run(["tmux", "display-message", "-p", "-t", window, "#{pane_pid}"]).out;
    if (quiet(["pgrep", "-x", "-P", pane, this.runs])) {
      run(["tmux", "set-buffer", "-b", "start-home-session", "--", prompt]);
      run(["tmux", "paste-buffer", "-p", "-d", "-b", "start-home-session", "-t", window]);
      run(["tmux", "send-keys", "-t", window, "Enter"]);
    } else {
      this.warn(`${this.runs} isn't running in ${name}:agent -- prompt not sent`);
    }
  }

  // This terminal onto the session, as tmux-goto does, in-process: attach
  // outside tmux, switch inside it, and from a floating scratchpad switch the
  // client that opened it and close the popup, so the session never lands
  // inside the popup. The launcher's last act: the attach replaces this
  // process, so no Bun process waits under the client.
  go(name: string) {
    return goto(`=${name}`);
  }

  // The same for Rex.

  /** rex's JSON answer, undefined when it fails. */
  rexJson(...args: string[]): any {
    const out = run(["rex", ...args], { stderr: "ignore" });
    if (!out.ok) return undefined;
    try {
      return JSON.parse(out.out);
    } catch {
      return undefined;
    }
  }

  // The Rex session of that name, while it's open.
  rexSession(name: string) {
    const file = `${this.state}/${name}.rex-session`;
    let id: string;
    try {
      id = readFileSync(file, "utf8").replace(/\n+$/, "");
    } catch {
      return undefined;
    }
    return id && quiet(["rex", "api", "call", "-s", id, "session.view"]) ? id : undefined;
  }

  // Any open Rex session of that label is another one's: this one's is known by id.
  rexTaken(name: string) {
    const sessions: { label?: string }[] = this.rexJson("ls", "--json")?.sessions ?? [];
    return sessions.some((s) => s.label === name);
  }

  // --interactive: the agent gets what a shell has (PATH, workmux's backend), from zshrc.
  rexOpen(name: string, prompt: string) {
    const created = run(["rex", "new", name, "-c", this.hq, "--window", "agent", "--interactive", "--json", "--",
      "zsh", "-c", this.agent(name, "rex", prompt)]);
    if (!created.ok) return undefined;
    let id: unknown;
    try {
      id = JSON.parse(created.out).session_id;
    } catch {
      // Not JSON: no id.
    }
    if (typeof id !== "string" || !id) {
      this.warn(`rex new gave no session id: ${created.out}`);
      return undefined;
    }
    writeFileSync(`${this.state}/${name}.rex-session`, `${id}\n`);
    return id;
  }

  // Sent between the bracketed-paste markers, so a newline doesn't submit; the
  // Enter follows on its own. Every call names the session with -s: run from a
  // Rex terminal, rex looks for a block in that terminal's session only.
  rexSend(session: string, prompt: string) {
    const windows: { label?: string; focused_block_id?: string }[] = this.rexJson("api", "call", "-s", session, "session.view")?.windows ?? [];
    const block = windows.find((w) => w.label === "agent")?.focused_block_id;
    const pid = block ? this.rexJson("block", "call", "-s", session, "-b", block, "process")?.child?.pid : undefined;
    if (block && pid && quiet(["pgrep", "-x", "-P", String(pid), this.runs])) {
      if (run(["rex", "send", "-s", session, "-b", block, "--", `\x1b[200~${prompt}\x1b[201~`]).ok)
        run(["rex", "send", "-s", session, "-b", block, "--", "\r"]);
    } else {
      this.warn(`${this.runs} isn't running in the session's agent window -- prompt not sent`);
    }
  }

  // Switching what the app shows needs Rex's Remote Control. The session switcher
  // is cmd+k in the Mac app, ctrl+k in rex-rune on Linux.
  rexGo(session: string) {
    const key = process.platform === "darwin" ? "cmd+k" : "ctrl+k";
    if (!quiet(["rex", "do", "session.select", `session_id=${session}`]))
      this.warn(`the session is open: switch to it with ${key} (switching from here needs Remote Control, in Rex's settings)`);
    return 0;
  }

  // The same for Herdr: its space's id, while Herdr's window is open and has one
  // of that name; two of a name is an error (names aren't unique there).
  herdrSpace(name: string) {
    const id = spaceNamed(name);
    return id ? spaces().find((s) => s.id === id)! : undefined;
  }

  // The space's agent terminal, while the agent runs there: one of its descendants is called that.
  herdrRunsAgent(name: string) {
    const terminals: { address?: string; where?: string }[] = this.herdrJson("ls", "--json")?.terminals ?? [];
    const address = terminals.find((t) => t.where === `${name} / agent`)?.address;
    const pid = address ? this.herdrJson("get", address)?.pid : undefined;
    if (typeof pid !== "number") return undefined;
    const ps = run(["ps", "-A", "-o", "pid=,ppid=,comm="], { stderr: "ignore" }).out.split("\n");
    const rows = ps.map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter((m) => m !== null);
    const todo = [pid];
    for (let pid2 = todo.pop(); pid2 !== undefined; pid2 = todo.pop())
      for (const [, child, parent, comm] of rows)
        if (Number(parent) === pid2) {
          if (comm!.split("/").pop() === this.runs) return address;
          todo.push(Number(child));
        }
    return undefined;
  }

  /** hc's JSON answer, undefined when it fails. */
  herdrJson(...args: string[]): any {
    const out = run(["hc", ...args], { stderr: "ignore" });
    if (!out.ok) return undefined;
    try {
      return JSON.parse(out.out);
    } catch {
      return undefined;
    }
  }

  // The session as a Herdr space, its one tab `agent` running the agent in the
  // worktree; an open one is shown again, with the prompt pasted when the agent
  // runs there.
  startHerdr(name: string, prompt: string) {
    let found;
    try {
      found = this.herdrSpace(name);
    } catch (error) {
      this.warn(error instanceof Error ? error.message : String(error));
      return 1;
    }
    if (found) {
      if (found.folder !== this.hq) {
        this.warn(`a Herdr space named '${name}' is open, not in its ${this.home} worktree -- pick another name`);
        return 1;
      }
      if (prompt) {
        const address = this.herdrRunsAgent(name);
        if (address) run(["hc", "send", address, prompt], { stdout: "ignore" });
        else this.warn(`${this.runs} isn't running in ${name}'s agent tab -- prompt not sent`);
      }
      const tab = found.tabs.find((t) => t.name === "agent") ?? found.tabs[0];
      if (tab) select(found.id, tab.id);
      return 0;
    }
    if (!this.ready(name)) return 1;
    try {
      const made = newSpace(name, this.hq, [{ name: "agent", command: this.agent(name, "herdr", prompt), focus: true }], true);
      select(made.space, made.focused);
    } catch (error) {
      this.warn(error instanceof Error ? error.message : String(error));
      return 1;
    }
    return 0;
  }

  // Its tmux session, its Rex session as its state file names it, or its Herdr
  // space (when Herdr's window is open) is open.
  isOpen(name: string) {
    let herdr = false;
    try {
      herdr = this.herdrSpace(name) !== undefined;
    } catch {
      // No Herdr window, or two spaces of that name: nothing says it's open.
    }
    return this.tmuxHas(name) || this.rexSession(name) !== undefined || herdr;
  }

  // What --list and --drop report of a session: its commits origin lacks
  // (none without a branch) and whether its worktree has uncommitted changes.
  unpushed(name: string, branch: string) {
    if (!this.hasBranch(name)) return 0;
    return Number(this.git("rev-list", "--count", `origin/${branch}..${name}`).out) || 0;
  }
  dirty(wt: string) {
    return existsSync(wt) && run(["git", "-C", wt, "status", "--porcelain"]).out !== "";
  }

  list() {
    const branch = this.defaultBranch();
    if (branch === undefined) {
      this.warn(`no bare clone of ${this.home} at ${this.bare}`);
      return 1;
    }
    this.git("worktree", "prune");
    const dir = `${this.bare}/all_worktrees`;
    const names = existsSync(dir)
      ? readdirSync(dir).filter((n) => !n.startsWith(".") && lstatSync(`${dir}/${n}`).isDirectory()).sort()
      : [];
    let n = 0;
    for (const name of names) {
      if (name === branch) continue;
      const open = this.isOpen(name) ? "open" : "closed";
      const dirty = this.dirty(`${dir}/${name}`) ? ", uncommitted changes" : "";
      console.log(`${name.padEnd(24)} ${open.padEnd(6)}  ${this.unpushed(name, branch)} commit(s) origin/${branch} lacks${dirty}`);
      n++;
    }
    if (!n) console.log(`no sessions in ${this.home}`);
    return 0;
  }

  drop(name: string, force: boolean) {
    const wt = `${this.bare}/all_worktrees/${name}`;
    const branch = this.defaultBranch();
    if (branch === undefined) {
      this.warn(`no bare clone of ${this.home} at ${this.bare}`);
      return 1;
    }
    if (!name || name === branch) {
      this.warn(`usage: ${this.cmd} --drop [--force] <name> (a session's, not '${branch}')`);
      return 1;
    }
    this.git("worktree", "prune");
    if (!existsSync(wt) && !this.hasBranch(name)) {
      this.warn(`no session named '${name}' in ${this.home}`);
      return 1;
    }
    if (this.isOpen(name)) {
      this.warn(`'${name}' is open -- close its session first (its agent runs in its worktree)`);
      return 1;
    }
    const ahead = this.unpushed(name, branch);
    const dirty = this.dirty(wt);
    if (!force && (ahead || dirty)) {
      this.warn(`'${name}' has work origin/${branch} lacks -- --force drops it anyway:`);
      if (ahead) run(["git", "-C", this.bare, "log", "--oneline", `origin/${branch}..${name}`], { stdout: 2 });
      if (dirty) run(["git", "-C", wt, "status", "--short"], { stdout: 2 });
      return 1;
    }
    if (existsSync(wt) && !this.git("worktree", "remove", ...(force ? ["--force"] : []), wt).ok) return 1;
    if (this.hasBranch(name) && !this.git("branch", "--quiet", "-D", name).ok) return 1;
    if (existsSync(this.state))
      for (const file of readdirSync(this.state)) if (file.startsWith(`${name}.`)) rmSync(`${this.state}/${file}`, { force: true });
    console.log(
      `dropped '${name}': its ${this.home} worktree, branch and state. Its feature worktrees in other repos stay: drop each as its repo says.`,
    );
    return 0;
  }

  // Ends a finished session: refuses uncommitted work or commits origin/<default>
  // lacks (never takes --force), moves out of the worktree before removing it so
  // nothing runs on a deleted cwd, removes the worktree, branch and state files,
  // then closes only this session's multiplexer session or space.
  finish(name: string) {
    const branch = this.defaultBranch();
    if (branch === undefined) {
      this.warn(`no bare clone of ${this.home} at ${this.bare}`);
      return 1;
    }
    if (!name || /[.:/\s]/.test(name) || name === branch) {
      this.warn(`usage: ${this.cmd} --finish <name> (a session's, not '${branch}')`);
      return 1;
    }
    const wt = `${this.bare}/all_worktrees/${name}`;
    this.git("worktree", "prune");
    if (!existsSync(wt) && !this.hasBranch(name)) {
      this.warn(`no session named '${name}' in ${this.home}`);
      return 1;
    }
    const unmerged = this.hasBranch(name) && !this.git("merge-base", "--is-ancestor", name, `origin/${branch}`).ok;
    const dirty = this.dirty(wt);
    if (unmerged || dirty) {
      this.warn(`'${name}' has work origin/${branch} lacks -- commit, merge and push it first:`);
      if (unmerged) run(["git", "-C", this.bare, "log", "--oneline", `origin/${branch}..${name}`], { stdout: 2 });
      if (dirty) run(["git", "-C", wt, "status", "--short"], { stdout: 2 });
      return 1;
    }
    this.hq = wt;
    const tmux = this.tmuxHas(name) && !this.taken(name);
    const rex = this.rexSession(name);
    let herdr: string | undefined;
    try {
      const space = this.herdrSpace(name);
      if (space && space.folder === wt) herdr = space.id;
    } catch {
      // No Herdr window, or two spaces of that name: nothing to close there.
    }
    process.chdir(this.bare);
    if (existsSync(wt) && !this.git("worktree", "remove", wt).ok) return 1;
    if (this.hasBranch(name) && !this.git("branch", "--quiet", "-D", name).ok) return 1;
    if (existsSync(this.state))
      for (const file of readdirSync(this.state)) if (file.startsWith(`${name}.`)) rmSync(`${this.state}/${file}`, { force: true });
    if (tmux) run(["tmux", "kill-session", "-t", `=${name}`]);
    if (rex) run(["rex", "kill", rex]);
    if (herdr) closeSpace(herdr);
    console.log(`finished '${name}': its ${this.home} worktree, branch and state.`);
    return 0;
  }

  async start(prompt: string, name: string, asked: Agent | undefined) {
    if (!name && process.stdin.isTTY && process.stdout.isTTY) {
      // A Ctrl-C before gum has the terminal reaches this process too.
      const cancel = () => process.exit(0);
      process.on("SIGINT", cancel);
      const answer = await gum(["input", "--prompt", "Session name: "], { capture: true });
      process.off("SIGINT", cancel);
      if (answer.code !== 0 || !answer.out) return 0;
      name = answer.out;
    }
    if (!this.check(name) || !this.pickAgent(name, asked)) return 1;
    this.hq = `${this.bare}/all_worktrees/${name}`;
    if (inHerdr()) return this.startHerdr(name, prompt);
    if (!process.env.TMUX && process.env.REX_BLOCK) {
      let session = this.rexSession(name);
      if (session === undefined) {
        if (this.rexTaken(name)) {
          this.warn(`a Rex session named '${name}' is open, not this one's -- pick another name`);
          return 1;
        }
        if (!this.ready(name)) return 1;
        session = this.rexOpen(name, prompt);
        if (session === undefined) return 1;
      } else if (prompt) {
        this.rexSend(session, prompt);
      }
      return this.rexGo(session);
    }
    if (this.taken(name)) {
      this.warn(`a tmux session named '${name}' is open, not in its ${this.home} worktree -- pick another name`);
      return 1;
    }
    if (!this.tmuxHas(name)) {
      if (!this.ready(name) || !(await this.open(name, prompt))) return 1;
    } else if (prompt) {
      this.send(name, prompt);
    }
    return this.go(name);
  }
}

function usage(cmd: string, home: string, prefix: string) {
  return [
    "usage:",
    `  ${cmd} [-a ${AGENTS.join("|")}] [-p <prompt>] [name]`,
    `  ${cmd} --list`,
    `  ${cmd} --finish <name>`,
    `  ${cmd} --drop [--force] <name>`,
    `  ${cmd} -h | --help`,
    "",
    `Manage agent sessions in ~/Repos/gh/josemiguelo/${home} (${prefix}_SESSION, ${prefix}_MUX).`,
    "",
    "Options:",
    `  -a, --agent <agent>  Agent for a new session (${AGENTS.join(", ")}; default: ${DEFAULT_AGENT})`,
    "  -p <prompt>          Initial prompt (or pasted into an open session's agent window)",
    "  --list               List every session's worktree, status, unpushed commits and changes",
    "  --finish <name>      Remove a pushed, clean session's worktree, branch, state and window",
    "  --drop <name>        Drop a closed session's worktree, branch and state (--force drops unpushed/dirty)",
    "  -h, --help           Show this help",
  ].join("\n");
}

/**
 * The launcher's arguments (`[-a agent] [-p prompt] [name]`, `--list`, `--drop [--force]
 * <name>`, `--finish <name>`, `-h | --help`), options anywhere, the last of each winning;
 * undefined after saying what's wrong.
 */
function parse(cmd: string, args: string[]) {
  const opts = {
    prompt: "",
    agent: undefined as Agent | undefined,
    list: false,
    drop: false,
    finish: false,
    force: false,
    help: false,
    rest: [] as string[],
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--") {
      opts.rest.push(...args.slice(i + 1));
      break;
    } else if (arg === "-h" || arg === "--help") opts.help = true;
    else if (arg === "--list") opts.list = true;
    else if (arg === "--drop") opts.drop = true;
    else if (arg === "--finish") opts.finish = true;
    else if (arg === "--force") opts.force = true;
    else if (arg === "-a" || arg === "--agent") {
      const agent = args[++i];
      if (agent === undefined || !isAgent(agent)) {
        process.stderr.write(`${cmd}: ${arg} takes ${AGENTS.join(", ")}${agent === undefined ? "" : `, not '${agent}'`}\n`);
        return undefined;
      }
      opts.agent = agent;
    } else if (arg === "-p") {
      if (i + 1 >= args.length) {
        process.stderr.write(`${cmd}: missing argument for option: -p\n`);
        return undefined;
      }
      opts.prompt = args[++i]!;
    } else if (arg.startsWith("-p")) opts.prompt = arg.slice(2);
    else if (arg.startsWith("-") && arg !== "-") {
      process.stderr.write(`${cmd}: bad option: ${arg}\n`);
      return undefined;
    } else opts.rest.push(arg);
  }
  return opts;
}

/**
 * Runs <command>'s arguments for <home>, whose agent reads <prefix>_SESSION
 * and <prefix>_MUX; returns the exit status.
 */
export async function startHomeSession(home: string, cmd: string, prefix: string, args: string[]): Promise<number> {
  // The prefix names environment variables: a capital letter, then capitals,
  // digits and underscores.
  if (!home || !cmd || !/^[A-Z][A-Z0-9_]*$/.test(prefix)) {
    process.stderr.write("home-session: usage: startHomeSession(<home repo>, <command>, <VARIABLE_PREFIX>, args)\n");
    return 1;
  }
  const opts = parse(cmd, args);
  if (!opts) return 1;
  if (opts.help) {
    console.log(usage(cmd, home, prefix));
    return 0;
  }
  const session = new Home(home, cmd, prefix);
  if (opts.list) return session.list();
  if (opts.finish) {
    if (opts.force) {
      session.warn("--finish never takes --force -- use --drop --force after closing the session");
      return 1;
    }
    return session.finish(opts.rest[0] ?? "");
  }
  if (opts.drop) return session.drop(opts.rest[0] ?? "", opts.force);
  return session.start(opts.prompt, opts.rest[0] ?? "", opts.agent);
}
