// A program run on this terminal, as a shell runs a command: the commands in
// ~/.local/bin that hand the terminal to another program (an editor, tmux,
// workmux, chezmoi) run it through this.
import { constants } from "node:os";

export type TerminalOptions = {
  /** The environment; process.env as it is now by default. */
  env?: Record<string, string | undefined>;
  /** Its working directory; this process's by default. */
  cwd?: string;
  /** Where its stdout goes: this terminal, or nowhere. */
  stdout?: "inherit" | "ignore";
};

/**
 * argv on this terminal: its exit status, 128 + the signal's number when one
 * ended it, 127 when argv[0] isn't on env's PATH. argv[0] is looked up on
 * env's PATH (Bun.spawn would search the PATH this process started with).
 * This process ignores Ctrl-C and Ctrl-\ meanwhile, as a shell does while a
 * command runs: they reach the program too, which decides what they mean, and
 * this returns once it has ended, never leaving it running behind the prompt.
 */
export async function run(argv: string[], { env = process.env, cwd, stdout = "inherit" }: TerminalOptions = {}) {
  const ignore = () => {};
  process.on("SIGINT", ignore);
  process.on("SIGQUIT", ignore);
  try {
    const bin = Bun.which(argv[0] ?? "", { PATH: env.PATH ?? "" });
    if (!bin) {
      console.error(`${argv[0]}: command not found`);
      return 127;
    }
    const p = Bun.spawn([bin, ...argv.slice(1)], { cwd, env, stdio: ["inherit", stdout, "inherit"] });
    const code = await p.exited;
    const signal = p.signalCode;
    return signal ? 128 + (typeof signal === "number" ? signal : constants.signals[signal]) : code;
  } finally {
    process.off("SIGINT", ignore);
    process.off("SIGQUIT", ignore);
  }
}
