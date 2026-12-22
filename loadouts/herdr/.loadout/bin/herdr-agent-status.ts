// Tells Herdr what an agent is doing, for a hook to call: the status Herdr shows
// on the agent's tab, in its Agents panel and in its notifications comes only
// from what the program reports (OSC 7501), and Cursor's `agent` reports none.
//
//   herdr-agent-status <idle|working|done|blocked|error> [--app <name>]
//
// A hook has no terminal of its own, so the report goes to the one above it:
// the tab the agent runs in. Outside a Herdr terminal ($HC_TERMINAL_ID unset:
// a hook runs wherever the agent does) it does nothing. A status is only for
// show, so a report that can't be made says why on stderr and still exits 0:
// it never fails the hook. Cursor's hooks.json calls it (home/dot_cursor/).
import { writeFileSync } from "node:fs";
import { ancestorTty, STATES, statusSequence, type State } from "#herdr";

const USAGE = `usage: herdr-agent-status <${STATES.join("|")}> [--app <name>]`;

/** The state and app from argv; throws the usage on anything else. */
function parse(args: string[]): { state: State; app?: string } {
  const [state, ...rest] = args;
  if (!(STATES as readonly string[]).includes(state ?? "")) throw new Error(USAGE);
  if (rest.length === 0) return { state: state as State };
  if (rest.length === 2 && rest[0] === "--app" && rest[1]) return { state: state as State, app: rest[1] };
  throw new Error(USAGE);
}

async function main(args: string[]) {
  const { state, app } = parse(args);
  // The hook's JSON on stdin is of no use here, but is read so the agent isn't left writing into a closed pipe.
  if (!process.stdin.isTTY) await Bun.stdin.text();
  // What a hook that reads this answers: nothing to change.
  console.log("{}");
  if (!process.env.HC_TERMINAL_ID) return;
  const tty = ancestorTty(process.pid);
  if (!tty) {
    process.stderr.write("herdr-agent-status: no terminal above this process to report to\n");
    return;
  }
  try {
    writeFileSync(tty, statusSequence(state, app));
  } catch (error) {
    process.stderr.write(`herdr-agent-status: couldn't write to ${tty}: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`herdr-agent-status: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
