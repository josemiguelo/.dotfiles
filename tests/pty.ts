// A command on a pseudo-terminal of its own, 80x24, from Bun's pty
// (Bun.spawn's `terminal`), for the tests of what asks on a terminal. Its
// output ends on EIO (Linux) or EOF (macOS) once every holder of the tty
// closed it. Also a command line for the shell tests:
//   loadout bun tests/pty.ts <command> [args…]
// prints the command's output and exits with its status.

export type PtyOptions = {
  env?: Record<string, string | undefined>;
  cwd?: string;
  /** Typed into the terminal: at once, or once the output holds `after`. */
  input?: string;
  after?: string;
  /** Kills the command after this many ms (default 15000). */
  timeout?: number;
};

/** Runs argv on a new pty; its exit code (null when killed by a signal) and all it printed there. */
export async function onPty(argv: string[], opts: PtyOptions = {}): Promise<{ code: number | null; out: string }> {
  const decoder = new TextDecoder();
  let out = "";
  let typed = opts.input === undefined;
  let closed!: () => void;
  const ended = new Promise<void>((resolve) => (closed = resolve));
  const type = (term: Bun.Terminal) => {
    if (typed || (opts.after !== undefined && !out.includes(opts.after))) return;
    typed = true;
    term.write(opts.input!);
  };
  const proc = Bun.spawn(argv, {
    cwd: opts.cwd,
    env: opts.env,
    terminal: {
      cols: 80,
      rows: 24,
      name: "xterm-256color",
      data: (term, bytes) => {
        out += decoder.decode(bytes, { stream: true });
        type(term);
      },
      exit: () => closed(),
    },
  });
  type(proc.terminal!);
  const timer = setTimeout(() => proc.kill(), opts.timeout ?? 15000);
  const code = await proc.exited;
  clearTimeout(timer);
  // What it printed last is read once the tty is closed; a process it left
  // holding the tty keeps that from happening, hence the bound.
  await Promise.race([ended, Bun.sleep(2000)]);
  proc.terminal!.close();
  return { code, out: out + decoder.decode() };
}

if (import.meta.main) {
  const { code, out } = await onPty(process.argv.slice(2), { env: process.env });
  process.stdout.write(out);
  process.exit(code ?? 1);
}
