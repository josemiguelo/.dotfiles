// gum for the scripts in ~/.local/bin: the real gum on this terminal, then
// the answers it leaves behind dropped. gum 2's interactive commands ask the
// terminal about display modes as they exit (DECRQM 2026/2027) without
// waiting for the answers, which then land on the prompt as
// `2026;2$y2027;0$y`, or get typed into whatever reads the terminal next.

/** The gum commands that query the terminal as they exit. */
const queries = new Set(["spin", "confirm", "choose", "input", "filter", "write", "file", "pager", "table"]);

export type GumOptions = {
  /** Capture stdout (choose, input, filter) instead of passing it through. */
  capture?: boolean;
  /** Text for gum's stdin (choose's and filter's items) instead of the terminal. */
  input?: string;
  /** The environment; process.env as it is now by default. */
  env?: Record<string, string | undefined>;
};

/**
 * gum with args, its stderr and (unless captured) stdout on this terminal.
 * Returns its exit code and captured output, trailing newlines dropped; a
 * failure is the caller's to judge (confirm exits 1 for no).
 */
export async function gum(args: string[], { capture = false, input, env = process.env }: GumOptions = {}) {
  const proc = Bun.spawn(["gum", ...args], {
    env,
    stdin: input === undefined ? "inherit" : new Blob([input]),
    stdout: capture ? "pipe" : "inherit",
    stderr: "inherit",
  });
  const out = capture ? await new Response(proc.stdout as ReadableStream).text() : "";
  const code = await proc.exited;
  if (queries.has(args[0] ?? "")) await drainTerminal();
  return { code, out: out.replace(/\n+$/, "") };
}

/** gum confirm: true for yes, false for no or a cancel. */
export const confirm = async (prompt: string, env?: GumOptions["env"]) =>
  (await gum(["confirm", "--", prompt], { env })).code === 0;

/**
 * drainTerminal drops what's waiting in the terminal's input: the terminal's
 * answers to a query, which arrive within a moment of it. A shell reads
 * the terminal with no echo, no line buffering and a 0.1s timeout, and puts
 * its settings back; bun's own stdin is never read, so a program started
 * after this still gets the terminal to itself. Nothing on a non-terminal.
 */
export async function drainTerminal() {
  if (!process.stdin.isTTY) return;
  await Bun.spawn(["sh", "-c", 's=$(stty -g) || exit 0; stty -icanon -echo min 0 time 1; cat >/dev/null; stty "$s"'], {
    env: process.env,
    stdio: ["inherit", "ignore", "ignore"],
  }).exited;
}
