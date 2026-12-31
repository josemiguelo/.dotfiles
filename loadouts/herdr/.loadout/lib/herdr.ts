// Herdr's desktop app as a script drives it: `herdr-app do <command>` and
// `herdr-app ls`, which work only while its window is open.
export type Tab = {
  name: string;
  /** What the tab runs; none: a shell. */
  command?: string;
  /** The tab shown when the space is selected. */
  focus: boolean;
};

export type Space = { id: string; name: string; folder?: string; active?: boolean; tabs: { id: string; name: string }[] };

/** herdr-app by its path, or an error saying where it's expected. */
function herdrApp(): string {
  const path = Bun.which("herdr-app", { PATH: process.env.PATH });
  if (!path) throw new Error("herdr-app isn't on PATH: install it with the herdr loadout (loadout program install herdr-app)");
  return path;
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
 * `name` there is an error, not a second one. Returns the tab's id.
 */
export function newTab(space: string, name: string, folder: string, command: string | undefined, show: boolean): string {
  const found = spaces().find((s) => s.id === space);
  if (!found) throw new Error(`no Herdr space ${space}`);
  if (found.tabs.some((t) => t.name === name)) throw new Error(`'${found.name}' already has a tab named '${name}'`);
  const id = run("tab.new", { space, name, folder, argv: argvOf(command), focus: show })?.tab;
  if (typeof id !== "string") throw new Error("herdr-app do tab.new gave no tab id");
  if (show) select(space, id);
  return id;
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
