// Opens a session of a bench home, for the palette's session launchers
// (command-palette/commands.tmpl).
//
//   bench-session-open <home> <topic> [--agent <agent>]
//       `bench session open`, on this terminal; exits as it does.
//   bench-session-open --probe <home> <topic>
//       whether the session exists, as a prompt's skipIf wants it: 0 when it does,
//       printing its agent ("saved" when it has none yet), 1 when it doesn't, 2 and
//       why on stderr when bench can't tell.
// BENCH_BIN names another bench.
const USAGE = "usage: bench-session-open <home> <topic> [--agent <agent>] | --probe <home> <topic>";
const BENCH = process.env.BENCH_BIN || "bench";

function bench(args: string[], output: "pipe" | "inherit") {
  if (!Bun.which(BENCH, { PATH: process.env.PATH ?? "" })) throw new Error(`${BENCH}: command not found`);
  return Bun.spawnSync([BENCH, "session", ...args], { env: process.env, stdin: output === "pipe" ? "ignore" : "inherit", stdout: output, stderr: output });
}

function probe(home: string, topic: string): number {
  const p = bench(["inspect", `${home}/${topic}`, "--json"], "pipe");
  const printed = p.stdout!.toString();
  let answer: any;
  try {
    answer = JSON.parse(printed);
  } catch {
    throw new Error(p.stderr!.toString().trim() || `bench session inspect printed no JSON: ${printed.trim() || "nothing"}`);
  }
  if (answer?.ok === true) {
    console.log(answer.data?.session?.agent?.active || "saved");
    return 0;
  }
  if (answer?.error?.code === "SESSION_NOT_FOUND") return 1;
  throw new Error(answer?.error?.message || `bench session inspect: ${printed.trim()}`);
}

function main(args: string[]): number {
  const probing = args[0] === "--probe";
  const [home, topic, ...rest] = probing ? args.slice(1) : args;
  if (!home || !topic || home.startsWith("-") || topic.startsWith("-")) throw new Error(USAGE);
  if (probing) {
    if (rest.length) throw new Error(USAGE);
    return probe(home, topic);
  }
  if (rest.length && (rest.length !== 2 || rest[0] !== "--agent" || !rest[1])) throw new Error(USAGE);
  const p = bench(["open", topic, "--home", home, ...rest], "inherit");
  // null: a signal ended it.
  return p.exitCode ?? 1;
}

try {
  process.exit(main(process.argv.slice(2)));
} catch (error) {
  process.stderr.write(`bench-session-open: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}
