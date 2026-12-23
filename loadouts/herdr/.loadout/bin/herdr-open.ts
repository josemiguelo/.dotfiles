// A feature worktree's session in the Herdr desktop app: one space named like
// workmux's session ("<project> <worktree>"), one tab per window of the
// worktree's .workmux.yaml. workmux makes the worktree (`add --headless`);
// Herdr owns everything shown. Herdr's window has to be open.
//
//   herdr-open worktree <path> [--config <file>] [--agent <command>] [--select]
//       makes the worktree's space if it has none, shows it with --select, and
//       prints its id. The tabs come from the worktree's .workmux.yaml, or from
//       --config's file (a layout kept at the repo's root, as workmux --config
//       takes one), or, with neither, from workmux's global config, as
//       workmux itself does. --agent is what `<agent>` stands for in the file;
//       without it, the `agent` the file names, else the global config's.
//   herdr-open close (<path> | --label <name>) [--if-open]
//       closes the worktree's space and ends its terminals. --label names the
//       space itself ("<project> <worktree>"), for a worktree that's already
//       gone, whose path git can no longer turn into a name. --if-open makes a
//       space that isn't open, or Herdr's window being closed, no error.
//
//   herdr-open tab --space <label> --name <tab> --folder <dir> [--command <command>] [--select]
//       one more tab in the space called <label>, running <command> in <dir>
//       (a shell without one), and prints its id. A space that isn't open, or a
//       tab of that name already there, is an error.
//
// Each tab is one terminal: a window with several panes is an error.
import { agentOf, closeSpace, globalWorkmuxText, newSpace, newTab, select, spaceLabel, spaceNamed, spaces, tabsFor, workmuxConfig } from "#herdr";

const HOME = process.env.HOME!;

const USAGE =
  "usage: herdr-open worktree <path> [--config <file>] [--agent <command>] [--select] | close (<path> | --label <name>) [--if-open] | tab --space <label> --name <tab> --folder <dir> [--command <command>] [--select]";

/** The options of `tab`; throws the usage on anything else. */
function parseTab(args: string[]) {
  const opts: Record<string, string> = {};
  let show = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--select") show = true;
    else if (arg === "--space" || arg === "--name" || arg === "--folder" || arg === "--command") {
      const value = args[++i];
      if (!value || arg.slice(2) in opts) throw new Error(USAGE);
      opts[arg.slice(2)] = value;
    } else throw new Error(USAGE);
  }
  if (!opts.space || !opts.name || !opts.folder) throw new Error(USAGE);
  return { space: opts.space, name: opts.name, folder: opts.folder, command: opts.command, show };
}

/** One more tab in the space called `label`. */
function tab(args: string[]) {
  const { space, name, folder, command, show } = parseTab(args);
  const id = spaceNamed(space);
  if (!id) throw new Error(`'${space}' isn't open`);
  console.log(newTab(id, name, folder, command, show));
  return 0;
}

/** The path and options after the subcommand; throws the usage on anything else. */
function parse(args: string[]) {
  const rest: string[] = [];
  let agent: string | undefined;
  let config: string | undefined;
  let label: string | undefined;
  let show = false;
  let ifOpen = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--select") show = true;
    else if (arg === "--if-open") ifOpen = true;
    else if (arg === "--agent" || arg === "--config" || arg === "--label") {
      const value = args[++i];
      if (!value) throw new Error(USAGE);
      if (arg === "--agent") agent = value;
      else if (arg === "--config") config = value;
      else label = value;
    } else if (arg.startsWith("--")) throw new Error(USAGE);
    else rest.push(arg);
  }
  // close takes a path or a --label, a worktree one path.
  if (rest.length > 1 || (rest.length === 0 && !label) || (rest.length === 1 && label)) throw new Error(USAGE);
  return { path: rest[0]?.replace(/\/+$/, ""), agent, config, show, label, ifOpen };
}

/** Closes the space called `label`. With `ifOpen`, one that isn't open, or no Herdr window, is quietly nothing to do. */
function close(label: string, ifOpen: boolean) {
  let open: string | undefined;
  try {
    open = spaceNamed(label);
  } catch (error) {
    if (!ifOpen) throw error;
    return 0;
  }
  if (open) closeSpace(open);
  else if (!ifOpen) console.warn(`herdr-open: '${label}' isn't open`);
  return 0;
}

async function main(sub: string | undefined, args: string[]) {
  if (sub === "tab") return tab(args);
  if (sub !== "worktree" && sub !== "close") throw new Error(USAGE);
  const { path, agent, config, show, label: named, ifOpen } = parse(args);
  if (sub === "close") return close(named ?? spaceLabel(path!), ifOpen);
  if (named || ifOpen || !path) throw new Error(USAGE);
  const label = spaceLabel(path);
  const open = spaceNamed(label);
  if (open) {
    // Already there: shown only on request, never rebuilt (its tabs may hold work).
    if (show) {
      const tab = spaces().find((s) => s.id === open)?.tabs[0]?.id;
      if (tab) select(open, tab);
    }
    console.log(open);
    return 0;
  }
  const text = await workmuxConfig(path, config);
  // --agent, else the file's own `agent`, else workmux's global one: none is an error, in tabsFor, if a tab needs it.
  const tabs = tabsFor(text, { agent: agent ?? agentOf(text) ?? agentOf(await globalWorkmuxText()), name: label.split(" ").pop()! });
  const made = newSpace(label, path, tabs, show);
  if (show) select(made.space, made.focused);
  console.log(made.space);
  return 0;
}

if (import.meta.main) {
  process.env.PATH = `${HOME}/.local/bin:${process.env.PATH}`;
  try {
    process.exit(await main(process.argv[2], process.argv.slice(3)));
  } catch (error) {
    process.stderr.write(`herdr-open: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
