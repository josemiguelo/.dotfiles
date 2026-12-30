// Herdr's desktop app as a script drives it: `herdr-app do <command>` and
// `herdr-app ls`, which work only while its window is open. A feature's
// worktree is one space, and each window of its layout (.workmux.yaml, else
// ~/.config/herdr-open/layout.yaml) one tab.
import { existsSync } from "node:fs";

export type Tab = {
  name: string;
  /** What the tab runs; none: a shell. */
  command?: string;
  /** The pane `focus: true` marks: the tab shown when the space is selected. */
  focus: boolean;
};

/** What a pane or window of .workmux.yaml may hold, as far as a tab can follow it. */
type Pane = { command?: unknown; focus?: unknown; split?: unknown };
type Window = { name?: unknown; panes?: unknown };

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** The first word of a command, used to name a tab with no explicit name. */
const firstWord = (command: string) => command.trim().split(/\s+/)[0]!.split("/").pop()!;

/**
 * The tabs a worktree's .workmux.yaml asks for (`config` is its text, undefined
 * without one): a tab per window, or one for the top-level `panes`. A tab is
 * one terminal, so a window with several panes, or a `<agent>` command with no
 * `agent` to put there, is an error rather than a layout that quietly drops
 * part of what the file says.
 */
export function tabsFor(config: string | undefined, { agent, name }: { agent?: string; name: string }): Tab[] {
  const parsed: unknown = config === undefined ? {} : Bun.YAML.parse(config);
  const file: Record<string, unknown> = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  if (file.windows !== undefined && file.panes !== undefined) throw new Error(".workmux.yaml has both windows and panes: it can have only one");
  if (file.windows !== undefined && !Array.isArray(file.windows)) throw new Error(".workmux.yaml: windows isn't a list");
  const windows: Window[] = (file.windows as Window[] | undefined) ?? (file.panes === undefined ? [] : [{ name, panes: file.panes }]);
  if (windows.length === 0) return [{ name: "shell", focus: true }];
  return windows.map((window, i) => {
    const panes = window?.panes === undefined ? [] : window.panes;
    if (!Array.isArray(panes)) throw new Error(`.workmux.yaml: window ${i + 1}: panes isn't a list`);
    const label = str(window?.name) ?? `${i + 1}`;
    if (panes.length > 1) throw new Error(`.workmux.yaml: window '${label}' has ${panes.length} panes: a Herdr tab is one terminal, so give each its own window`);
    const pane: Pane = panes[0] ?? {};
    let command = str(pane.command);
    if (command?.includes("<agent>")) {
      if (!agent) throw new Error(`.workmux.yaml: window '${label}' runs <agent>: pass --agent <command>`);
      command = command.replaceAll("<agent>", agent);
    }
    return { name: str(window?.name) ?? (command ? firstWord(command) : "shell"), command, focus: pane.focus === true };
  });
}

/** The name of a worktree's space: "<project> <worktree>". */
export function spaceLabel(worktree: string): string {
  const proc = Bun.spawnSync(["git", "-C", worktree, "worktree", "list", "--porcelain"], { env: process.env, stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) throw new Error(`${worktree} isn't in a git repository`);
  const project = (proc.stdout.toString().split("\n").find((l) => l.startsWith("worktree "))?.slice(9) ?? "").split("/").pop();
  if (!project) throw new Error(`git worktree list in ${worktree} named no repository`);
  return `${project} ${worktree.replace(/\/+$/, "").split("/").pop()}`;
}

/** Herdr's default worktree layout: $XDG_CONFIG_HOME/herdr-open/layout.yaml, else ~/.config/herdr-open/layout.yaml. */
export const globalLayout = () => `${process.env.XDG_CONFIG_HOME || `${process.env.HOME}/.config`}/herdr-open/layout.yaml`;

/** The text of Herdr's default worktree layout; undefined without one. */
export async function globalLayoutText(): Promise<string | undefined> {
  const file = globalLayout();
  return existsSync(file) ? await Bun.file(file).text() : undefined;
}

/**
 * The text of `file`, or of the worktree's own .workmux.yaml when none is
 * given, or of Herdr's default layout when the worktree has none (a project
 * file's windows replace the default ones); undefined when there's neither.
 * A file that's named has to exist.
 */
export async function workmuxConfig(worktree: string, file?: string): Promise<string | undefined> {
  if (file) {
    if (!existsSync(file)) throw new Error(`${file} doesn't exist`);
    return await Bun.file(file).text();
  }
  const own = `${worktree}/.workmux.yaml`;
  return existsSync(own) ? await Bun.file(own).text() : await globalLayoutText();
}

/** The `agent` a layout file names (the command `<agent>` stands for); undefined when it names none. */
export function agentOf(config: string | undefined): string | undefined {
  if (config === undefined) return undefined;
  const parsed: unknown = Bun.YAML.parse(config);
  const agent = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).agent : undefined;
  return str(agent);
}

export type Space = { id: string; name: string; folder?: string; active?: boolean; tabs: { id: string; name: string }[] };

/** herdr-app by its path, or an error saying where it's expected. */
function herdrApp(): string {
  const path = Bun.which("herdr-app", { PATH: process.env.PATH });
  if (!path) throw new Error("herdr-app isn't on PATH: install it with the herdr loadout (loadout program install herdr-app)");
  return path;
}

/** The label a worktree's tab has on its terminal, its folder: the omarchy layout's switcher lists these. */
export const WORKTREE_LABEL = "herdr-open.worktree";

/** Sets one label on a terminal, with hc. */
function labelTerminal(terminal: string, key: string, value: string) {
  const hc = Bun.which("hc", { PATH: process.env.PATH });
  if (!hc) throw new Error("hc isn't on PATH: install it with the herdr loadout (loadout program install herdr-core)");
  const proc = Bun.spawnSync([hc, "label", terminal, `${key}=${value}`], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) throw new Error(`hc label ${terminal}: ${proc.stderr.toString().trim() || `exit ${proc.exitCode}`}`);
}

/** `herdr-app <args>` and its JSON answer; throws with what it printed when it fails (the window not open, an unknown id). */
function call(args: string[]): any {
  const proc = Bun.spawnSync([herdrApp(), ...args], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const out = proc.stdout.toString();
  const failed = proc.exitCode !== 0;
  let json: any;
  try {
    json = JSON.parse(out);
  } catch {
    json = undefined;
  }
  if (failed || json?.error) {
    const why = json?.error ?? (proc.stderr.toString().trim() || out.trim() || `exit ${proc.exitCode}`);
    throw new Error(`herdr-app ${args.slice(0, args[0] === "do" ? 2 : 1).join(" ")}: ${why} (is Herdr's window open?)`);
  }
  return json;
}

/** `herdr-app do <command>` with its arguments as flags: lists as JSON, booleans as true or false. */
function run(command: string, args: Record<string, string | string[] | boolean | undefined>): any {
  const flags = Object.entries(args).flatMap(([key, value]) =>
    value === undefined ? [] : [`--${key}`, Array.isArray(value) ? JSON.stringify(value) : String(value)],
  );
  return call(["do", command, ...flags]);
}

/** The spaces of the open window. */
export function spaces(): Space[] {
  return (call(["ls"]).spaces ?? []) as Space[];
}

/** The id of the one space named `name`, undefined when none; two with a name is an error (names aren't unique in Herdr). */
export function spaceNamed(name: string): string | undefined {
  const found = spaces().filter((s) => s.name === name);
  if (found.length > 1) throw new Error(`${found.length} Herdr spaces are named '${name}': close the extra ones`);
  return found[0]?.id;
}

/** argv for a tab's command; Herdr runs it in a login shell that stays open when it ends. */
const argvOf = (command: string | undefined) => (command ? ["zsh", "-c", command] : undefined);

/**
 * A space named `name` in `folder` with a tab per `tabs`, shown only when
 * `select`. The first tab comes with the space, the rest after. Returns the
 * space's id and the id of the tab marked `focus` (the first when none is).
 */
export function newSpace(name: string, folder: string, tabs: Tab[], select: boolean): { space: string; focused: string } {
  const [first, ...rest] = tabs;
  if (!first) throw new Error("a space needs a tab");
  const made = run("space.new", { name, folder, tab: first.name, argv: argvOf(first.command), focus: select });
  const space = made?.space;
  const ids: string[] = [made?.tab];
  if (typeof space !== "string" || typeof ids[0] !== "string") throw new Error("herdr-app do space.new gave no space and tab id");
  for (const tab of rest) {
    const id = run("tab.new", { space, name: tab.name, folder, argv: argvOf(tab.command), focus: false })?.tab;
    if (typeof id !== "string") throw new Error("herdr-app do tab.new gave no tab id");
    ids.push(id);
  }
  return { space, focused: ids[Math.max(0, tabs.findIndex((t) => t.focus))]! };
}

/**
 * One more tab in the space, last, shown only when `show`: a terminal in
 * `folder` running `command` (a shell without one). A tab already called
 * `name` there is an error, not a second one. With `worktree`, its terminal gets
 * WORKTREE_LABEL. Returns the tab's id.
 */
export function newTab(space: string, name: string, folder: string, command: string | undefined, show: boolean, worktree = false): string {
  const found = spaces().find((s) => s.id === space);
  if (!found) throw new Error(`no Herdr space ${space}`);
  if (found.tabs.some((t) => t.name === name)) throw new Error(`'${found.name}' already has a tab named '${name}'`);
  const made = run("tab.new", { space, name, folder, argv: argvOf(command), focus: show });
  const id = made?.tab;
  if (typeof id !== "string") throw new Error("herdr-app do tab.new gave no tab id");
  if (show) select(space, id);
  if (worktree) {
    try {
      if (typeof made.terminal !== "string") throw new Error("herdr-app do tab.new gave no terminal");
      labelTerminal(made.terminal, WORKTREE_LABEL, folder);
    } catch (error) {
      throw new Error(`tab '${name}' (${id}) is open but isn't marked as a worktree: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return id;
}

/**
 * The space of a worktree, made when it has none (its tabs from the worktree's
 * layout, see tabsFor) and shown when `show`; its id. A space already open is
 * never rebuilt: its tabs may hold work.
 */
export async function openWorktree(path: string, { config, agent, show }: { config?: string; agent?: string; show: boolean }): Promise<string> {
  const label = spaceLabel(path);
  const open = spaceNamed(label);
  if (open) {
    if (show) {
      const tab = spaces().find((s) => s.id === open)?.tabs[0]?.id;
      if (tab) select(open, tab);
    }
    return open;
  }
  const text = await workmuxConfig(path, config);
  // --agent, else the file's own `agent`, else Herdr's default layout's: none is an error, in tabsFor, if a tab needs it.
  const tabs = tabsFor(text, { agent: agent ?? agentOf(text) ?? agentOf(await globalLayoutText()), name: label.split(" ").pop()! });
  const made = newSpace(label, path, tabs, show);
  if (show) select(made.space, made.focused);
  return made.space;
}

/** Shows the space, on the tab it had selected. */
export function showSpace(space: string) {
  run("space.select", { id: space });
}

/** Shows the space and one of its tabs. */
export function select(space: string, tab: string) {
  run("space.select", { id: space });
  run("tab.select", { id: tab });
}

/** Closes the space and ends its terminals. */
export function closeSpace(id: string) {
  run("space.close", { id, confirmed: true });
}

// ─── status: what a program tells Herdr it's doing ────────────────────────

/** The states OSC 7501, Herdr's Program Status Protocol, takes. */
export const STATES = ["idle", "working", "done", "blocked", "error"] as const;
export type State = (typeof STATES)[number];

/** The report of `state`, from `app` when given: what a terminal's status is made of. */
export const statusSequence = (state: State, app?: string) => `\x1b]7501;state=${state}${app ? `:app=${app}` : ""}\x1b\\`;

type Process = { tty?: string; ppid?: number };

/** A process's terminal ("ttys003", "pts/3") and parent, from ps; none for a pid ps doesn't know. */
function psProcess(pid: number): Process | undefined {
  const proc = Bun.spawnSync(["ps", "-o", "tty=,ppid=", "-p", String(pid)], { env: process.env, stdout: "pipe", stderr: "ignore" });
  const [tty, ppid] = proc.stdout.toString().trim().split(/\s+/);
  if (proc.exitCode !== 0 || !ppid) return undefined;
  // ps names no terminal "?" (Linux) or "??" (macOS).
  return { tty: tty && /^[A-Za-z0-9/]+$/.test(tty) ? tty : undefined, ppid: Number(ppid) };
}

/**
 * The device of the nearest terminal at or above `pid`, undefined when none is.
 * A hook runs with no terminal of its own (so /dev/tty isn't there for it), but
 * the agent that started it is on the tab's: writing to that device reaches
 * Herdr as the program's own output.
 */
export function ancestorTty(pid: number, lookup: (pid: number) => Process | undefined = psProcess): string | undefined {
  for (let depth = 0; depth < 64 && pid > 1; depth++) {
    const proc = lookup(pid);
    if (!proc) return undefined;
    if (proc.tty) return `/dev/${proc.tty}`;
    if (!proc.ppid) return undefined;
    pid = proc.ppid;
  }
  return undefined;
}
