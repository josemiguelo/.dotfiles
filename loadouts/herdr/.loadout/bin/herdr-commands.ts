// The command palette's registry (~/.config/command-palette/commands, and
// commands.local beside it; see command-palette) for the `commands` mod of the
// Herdr app (home/private_dot_config/herdr-app/mods/commands): what it lists,
// and running one in a tab. Herdr's window has to be open for `run`.
//
//   herdr-commands list
//       JSON: [{ name, description, command, mode, questions }]. `command` is
//       what runs (the third field, else the name); `mode` is `args` (asks once
//       for the arguments), `no-args` (runs at once) or `ask` (one question each,
//       `questions`; it wins over no-args).
//   herdr-commands run (--space <id> | --new-space) --folder <dir> --name <name> --command <line> (--args <text> | --answer <text>...)
//       a new tab in the space (or a new space when --new-space is given), in
//       <dir>, running `zsh -ic "<line> <arguments>"`: --args goes in as typed,
//       as it would on a command line, each --answer as one quoted word. The
//       tab (and its space, if it was the only tab) ends when the command
//       succeeds; when it fails it says so and waits for a key. A tab of that
//       name already there gets a number after it.
// COMMAND_PALETTE_COMMANDS points at another registry, as for command-palette.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newSpace, newTab, spaces } from "#herdr";
import { quote } from "../../../command-palette/.loadout/bin/command-palette.ts";

export type Command = { name: string; description: string; command: string; mode: "args" | "no-args" | "ask"; questions: string[] };

const USAGE =
  "usage: herdr-commands list | run (--space <id> | --new-space) --folder <dir> --name <name> --command <line> (--args <text> | --answer <text>...)";

const registry = () => process.env.COMMAND_PALETTE_COMMANDS || `${process.env.XDG_CONFIG_HOME || `${process.env.HOME}/.config`}/command-palette/commands`;

/** The registry's commands (`<registry>.local` after it), as command-palette reads them: '#' comments and blank lines skipped. A registry that's missing is an error; its .local is optional. */
export function commands(): Command[] {
  const file = registry();
  if (!existsSync(file)) throw new Error(`no registry at ${file}`);
  const lines = [file, `${file}.local`].filter(existsSync).flatMap((f) => readFileSync(f, "utf8").split("\n"));
  return lines
    .filter((line) => !/^\s*(#|$)/.test(line))
    .map((line) => {
      const [name = "", description = "", command = "", noArgs = "", asks = ""] = line.split("\t");
      const questions = asks.split("|").filter(Boolean);
      return { name, description, command: command || name, mode: questions.length ? "ask" : noArgs === "no-args" ? "no-args" : "args", questions };
    });
}

/**
 * The script a command's tab runs: it waits for the tab's id (written once the
 * tab exists, at `idFile`), runs the line, then closes the tab on success or,
 * on failure, says so and waits for a key. It runs in an interactive zsh (the
 * line may use the person's aliases), so its own rm is `command rm`: an alias
 * of rm (one that refuses it, say) mustn't stop the cleanup.
 */
export function scriptFor(line: string, idFile: string): string {
  return [
    `while [ ! -s ${quote(idFile)} ]; do sleep 0.05; done`,
    `TAB=$(<${quote(idFile)}); command rm -rf ${quote(join(idFile, ".."))}`,
    line,
    "code=$?",
    `if (( code )); then print; print -r -- "exited $code; press a key to close"; read -k1; else herdr-app do tab.close --id "$TAB" --confirmed true >/dev/null; fi`,
    "exit $code",
  ].join("\n");
}

/** `name`, or `name 2`, `name 3`… when the space has a tab called that. */
function freeName(space: string, name: string): string {
  const taken = new Set(spaces().find((s) => s.id === space)?.tabs.map((t) => t.name));
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${name} ${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

function run(args: string[]) {
  const opts: Record<string, string> = {};
  const answers: string[] = [];
  let createSpace = false;
  for (let i = 0; i < args.length; ) {
    const flag = args[i]!;
    if (flag === "--new-space") {
      if (createSpace) throw new Error(USAGE);
      createSpace = true;
      i += 1;
      continue;
    }
    const value = args[i + 1];
    if (value === undefined) throw new Error(USAGE);
    if (flag === "--answer") answers.push(value);
    else if (flag === "--space" || flag === "--folder" || flag === "--name" || flag === "--command" || flag === "--args") {
      if (flag.slice(2) in opts) throw new Error(USAGE);
      opts[flag.slice(2)] = value;
    } else throw new Error(USAGE);
    i += 2;
  }
  const hasSpace = "space" in opts;
  const { space, folder, name, command, args: typed } = opts;
  if (hasSpace === createSpace || (hasSpace && !space) || !folder || !name || !command || (typed !== undefined && answers.length)) {
    throw new Error(USAGE);
  }
  const words = typed ?? answers.map(quote).join(" ");
  const dir = mkdtempSync(join(tmpdir(), "herdr-commands-"));
  const idFile = join(dir, "id");
  const tabCommand = `zsh -ic ${quote(scriptFor(`${command} ${words}`.trimEnd(), idFile))}`;
  try {
    const id = createSpace
      ? newSpace(name, folder, [{ name, command: tabCommand, focus: true }], true).focused
      : newTab(space!, freeName(space!, name), folder, tabCommand, true);
    writeFileSync(idFile, `${id}\n`);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return 0;
}

async function main(sub: string | undefined, args: string[]) {
  if (sub === "list" && !args.length) {
    console.log(JSON.stringify(commands()));
    return 0;
  }
  if (sub === "run") return run(args);
  throw new Error(USAGE);
}

if (import.meta.main) {
  process.env.PATH = `${process.env.HOME}/.local/bin:${process.env.PATH}`;
  try {
    process.exit(await main(process.argv[2], process.argv.slice(3)));
  } catch (error) {
    process.stderr.write(`herdr-commands: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
