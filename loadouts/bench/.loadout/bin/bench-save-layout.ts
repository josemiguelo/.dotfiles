// Saves the open tabs of the current Herdr space, but the one it runs in, as
// the layout in .bench.toml in the space's folder: the palette's "Save session
// layout" (command-palette/commands.tmpl).
//
//   bench-save-layout [--no-commands]
//       --no-commands leaves out what runs in the tabs.
// bench replaces the whole file, so one that holds more than a layout (hooks, a
// home) is refused, not lost. BENCH_BIN names another bench.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const USAGE = "usage: bench-save-layout [--no-commands]";
const BENCH = process.env.BENCH_BIN || "bench";

function saveLayout(args: string[], output: "pipe" | "inherit") {
  if (!Bun.which(BENCH, { PATH: process.env.PATH ?? "" })) throw new Error(`${BENCH}: command not found`);
  return Bun.spawnSync([BENCH, "session", "save-layout", "--exclude-self", ...args], { env: process.env, stdin: "ignore", stdout: output, stderr: output });
}

/** The current space's folder, from bench's plan. */
function spaceFolder(flags: string[]): string {
  const p = saveLayout(["--plan", "--json", ...flags], "pipe");
  const printed = p.stdout!.toString();
  let answer: any;
  try {
    answer = JSON.parse(printed);
  } catch {
    throw new Error(p.stderr!.toString().trim() || `bench session save-layout printed no JSON: ${printed.trim() || "nothing"}`);
  }
  if (!answer?.ok) throw new Error(answer?.error?.message || `bench session save-layout: ${printed.trim()}`);
  const folder = answer.data?.space?.cwd;
  if (typeof folder !== "string" || !folder) throw new Error("current space has no directory to save .bench.toml into");
  return folder;
}

/** Throws when replacing the file would lose more than a layout. */
function onlyLayout(file: string) {
  if (!existsSync(file)) return;
  let config: object;
  try {
    config = Bun.TOML.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} can't be read as TOML, so it isn't replaced: ${error instanceof Error ? error.message : String(error)}`);
  }
  const others = Object.keys(config).filter((key) => key !== "layout");
  if (others.length) throw new Error(`${file} also has ${others.join(", ")}, which saving would delete: put the tabs in it by hand, from 'bench session save-layout'`);
}

function main(args: string[]): number {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--no-commands")) throw new Error(USAGE);
  const out = join(spaceFolder(args), ".bench.toml");
  onlyLayout(out);
  const p = saveLayout(["--out", out, "--force", ...args], "inherit");
  // null: a signal ended it.
  if (p.exitCode !== 0) return p.exitCode ?? 1;
  console.log(`Saved layout to ${out}`);
  return 0;
}

try {
  process.exit(main(process.argv.slice(2)));
} catch (error) {
  process.stderr.write(`bench-save-layout: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}
