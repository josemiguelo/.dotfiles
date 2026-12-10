// A program run on this terminal, as a shell runs a command: the commands in
// ~/.local/bin that hand the terminal to another program (an editor, tmux,
// workmux, chezmoi) run it through this, and wait for it (run) or, when it's
// their last act, become it (exec).
import { dlopen, FFIType, ptr, read } from "bun:ffi";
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

/** libc's path: glibc's on Linux, libSystem on macOS. */
function libcPath() {
  if (process.platform === "linux") return "libc.so.6";
  if (process.platform === "darwin") return "libSystem.B.dylib";
  throw new Error(`exec: no libc known for ${process.platform}`);
}

/** What exec calls in libc; opened on the first exec. */
function libc() {
  const path = libcPath();
  const { symbols } = dlopen(path, {
    execve: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
    signal: { args: [FFIType.i32, FFIType.ptr], returns: FFIType.ptr },
    // fcntl is variadic and bun:ffi calls only fixed arguments. Its third
    // argument goes both in the third register (where Linux's ABIs and macOS
    // on Intel read a variadic int) and in the first stack slot (where macOS
    // on Apple silicon reads it): five padding registers fill the rest.
    fcntl: {
      args: [FFIType.i32, FFIType.i32, FFIType.i32, FFIType.i64, FFIType.i64, FFIType.i64, FFIType.i64, FFIType.i64, FFIType.i32],
      returns: FFIType.i32,
    },
    strerror: { args: [FFIType.i32], returns: FFIType.cstring },
  });
  // errno, through the function each libc names for its address.
  const errnoAt =
    process.platform === "linux"
      ? dlopen(path, { __errno_location: { args: [], returns: FFIType.ptr } }).symbols.__errno_location
      : dlopen(path, { __error: { args: [], returns: FFIType.ptr } }).symbols.__error;
  return { ...symbols, errno: () => read.i32(errnoAt()!) };
}

/** s as a NUL-terminated C string. */
const cString = (s: string) => Buffer.from(`${s}\0`);

/** A NULL-terminated array of pointers to strings; the strings with it, to keep them alive. */
function cArray(strings: string[]) {
  const held = strings.map(cString);
  const array = new BigUint64Array(held.length + 1);
  held.forEach((s, i) => (array[i] = BigInt(ptr(s))));
  return { array, held };
}

/**
 * What's queued on stream, written: ended, which Bun's process.stdout and
 * process.stderr do without closing their file (console still writes there).
 * Bun shows no queue a write could wait behind: a write to a full pipe
 * returns false, then its rest is held where writableLength doesn't count it.
 */
const flush = (stream: NodeJS.WriteStream) => new Promise<void>((resolve) => stream.end(() => resolve()));

/**
 * Replaces this process with argv, as a shell's exec does: for a command
 * whose last act is handing the terminal to a program (tmux attach), so no
 * Bun process waits under it. Doesn't return, except with 127 when argv[0]
 * isn't on env's PATH, saying so (as run); throws errno's message if the exec
 * fails. argv[0] is looked up on env's PATH, and env is the program's whole
 * environment (process.env as it is now by default; the C environ is the one
 * this process started with).
 *
 * The program gets what a shell would give it. Stdout and stderr are flushed
 * first (console's writes are already out; process.stdout's may wait on a
 * full pipe). SIGPIPE and SIGXFSZ go back to their defaults: Bun ignores both, and
 * an ignored signal stays ignored across exec (a handler, as run's for Ctrl-C,
 * doesn't). Stdin, stdout and stderr are made blocking, should Bun have left
 * one non-blocking: that flag belongs to the open file, which the program
 * shares.
 */
export async function exec(argv: string[], { env = process.env }: Pick<TerminalOptions, "env"> = {}): Promise<number> {
  const bin = Bun.which(argv[0] ?? "", { PATH: env.PATH ?? "" });
  if (!bin) {
    console.error(`${argv[0]}: command not found`);
    return 127;
  }
  const c = libc();
  const path = cString(bin);
  const args = cArray(argv);
  const envp = cArray(Object.entries(env).flatMap(([k, v]) => (v === undefined ? [] : [`${k}=${v}`])));

  await Promise.all([flush(process.stdout), flush(process.stderr)]);
  for (const signal of [constants.signals.SIGPIPE, constants.signals.SIGXFSZ]) c.signal(signal, null);
  const F_GETFL = 3;
  const F_SETFL = 4;
  const O_NONBLOCK = process.platform === "linux" ? 0o4000 : 0x4;
  for (const fd of [0, 1, 2]) {
    const flags = c.fcntl(fd, F_GETFL, 0, 0n, 0n, 0n, 0n, 0n, 0);
    if (flags !== -1 && flags & O_NONBLOCK) c.fcntl(fd, F_SETFL, flags & ~O_NONBLOCK, 0n, 0n, 0n, 0n, 0n, flags & ~O_NONBLOCK);
  }

  c.execve(ptr(path), ptr(args.array), ptr(envp.array));
  const errno = c.errno();
  // Here only when execve failed; the buffers stay referenced up to the call.
  void [path, args, envp];
  throw new Error(`${argv[0]}: ${c.strerror(errno)}`);
}
