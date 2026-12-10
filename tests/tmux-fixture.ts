// A throwaway world for the tmux commands' tests: a $HOME holding a stub fzf
// theme and brew prefix, a PATH of fakes plus the few real tools the commands
// and loadout need, and real tmux on a server of its own. TMUX_TMPDIR points
// every socket into the fixture (kept under /tmp: a socket path past ~100
// characters fails), and the fake `tmux` runs the real one with -L test, as
// $TMUX, which the commands read, would otherwise name the socket. Never
// touches your server.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { command } from "./command-fixture.ts";

const which = (cmd: string) => Bun.which(cmd) ?? undefined;
const REAL_TMUX = which("tmux");

/** pid is the command's process's: loadout's. */
export type Result = { code: number; out: string; err: string; pid: number };

export function fixture() {
  if (!REAL_TMUX) throw new Error("tmux isn't installed");
  const work = realpathSync(mkdtempSync("/tmp/tmx."));
  const home = `${work}/home`;
  const fakebin = `${work}/fakebin`;
  const tools = `${work}/tools`;
  const calls = `${work}/tmux-calls.log`;
  const pids = `${work}/tmux-pids.log`;
  for (const dir of [`${home}/.local/bin`, `${home}/.local/lib`, `${home}/.config/fzf`, fakebin, tools]) mkdirSync(dir, { recursive: true });

  writeFileSync(`${home}/.config/fzf/theme.sh`, 'export FZF_DEFAULT_OPTS="--fixture-theme"\n');
  writeFileSync(`${home}/.local/lib/brew-prefix.sh`, `BREW_PREFIX=${work}/brew\n`);
  // The real tools the commands reach: sh for loadout's bun, bash for fzf's
  // theme.sh, git, cat for the fakes, lsof for the server's cwd on macOS.
  for (const cmd of ["sh", "bash", "git", "cat", "lsof"]) {
    const path = which(cmd);
    if (path) symlinkSync(path, `${tools}/${cmd}`);
  }

  /** A fake command on PATH: an sh script with body. */
  const fake = (name: string, body: string) => {
    writeFileSync(`${fakebin}/${name}`, `#!/bin/sh\n${body}\n`);
    chmodSync(`${fakebin}/${name}`, 0o755);
  };

  // Logs every call to $TMUX_CALLS, and with the pid it ran as to
  // $TMUX_PIDS; answers the queries a test can't get from
  // a server without attached clients when it's told to; runs the rest on
  // the test server.
  fake(
    "tmux",
    `printf '%s\\n' "$*" >> "$TMUX_CALLS"
printf '%s %s\\n' "$$" "$*" >> "$TMUX_PIDS"
case "$*" in
  "display-message -p #S") [ -n "\${FAKE_CURRENT_SESSION+x}" ] && { printf '%s\\n' "$FAKE_CURRENT_SESSION"; exit 0; } ;;
  list-clients*) [ -n "$FAKE_POPUP_CLIENT" ] && { printf '%s\\n' "$FAKE_POPUP_CLIENT"; exit 0; } ;;
  *session_last_attached*) [ -n "$FAKE_LAST_ATTACHED" ] && { cat "$FAKE_LAST_ATTACHED"; exit 0; } ;;
  attach-session*) [ -n "$FAKE_ATTACH" ] && exit 0 ;;
esac
exec ${REAL_TMUX} -L test "$@"`,
  );

  const env: Record<string, string> = {
    HOME: home,
    PATH: `${fakebin}:${tools}`,
    TMUX_TMPDIR: work,
    TMUX_CALLS: calls,
    TMUX_PIDS: pids,
    SHELL: "/bin/sh",
    TERM: process.env.TERM || "xterm-256color",
    ...(process.env.LANG ? { LANG: process.env.LANG } : {}),
  };

  /** Runs one of tmux's commands as its shim does, from cwd. */
  async function run(name: string, args: string[] = [], opts: { cwd?: string; env?: Record<string, string | undefined> } = {}): Promise<Result> {
    const proc = Bun.spawn(command("tmux", name, ...args), {
      cwd: opts.cwd ?? work,
      env: Object.fromEntries(Object.entries({ ...env, ...opts.env }).filter(([, v]) => v !== undefined)) as Record<string, string>,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    return { code, out, err, pid: proc.pid };
  }

  /** The real tmux on the test server: its stdout, trailing newlines dropped. */
  function tmux(...args: string[]) {
    const r = spawnSync(REAL_TMUX!, ["-L", "test", ...args], { env: { ...env, TMUX: undefined }, cwd: work, encoding: "utf8" });
    return { code: r.status ?? 1, out: (r.stdout ?? "").replace(/\n+$/, "") };
  }

  /** The sessions on the test server, sorted, one string. */
  const sessions = () => tmux("list-sessions", "-F", "#S").out.split("\n").filter(Boolean).sort().join(" ");

  /** Ends the test server and waits until it's gone: kill-server returns before the server exits. */
  async function killServer() {
    tmux("kill-server");
    for (let i = 0; i < 20 && tmux("list-sessions").code === 0; i++) await Bun.sleep(100);
  }

  /** The tmux calls logged since the last reset. */
  const tmuxCalls = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");
  const resetCalls = () => {
    writeFileSync(calls, "");
    writeFileSync(pids, "");
  };
  /** The pid the last tmux call starting with args ran as, since the last reset; undefined without one. */
  const tmuxPid = (args: string) => {
    const lines = (existsSync(pids) ? readFileSync(pids, "utf8") : "").split("\n");
    const line = lines.filter((l) => l.slice(l.indexOf(" ") + 1).startsWith(args)).pop();
    return line ? Number(line.slice(0, line.indexOf(" "))) : undefined;
  };

  async function cleanup() {
    await killServer();
    rmSync(work, { recursive: true, force: true });
  }

  return { work, home, fakebin, tools, env, fake, run, tmux, sessions, killServer, tmuxCalls, resetCalls, tmuxPid, cleanup };
}

/** git in dir, quietly; throws when it fails. */
export function git(dir: string, ...args: string[]) {
  const r = spawnSync("git", ["-C", dir, "-c", "user.email=t@t", "-c", "user.name=t", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

/** A bare repo at path with one commit on main, seeded through a throwaway clone. */
export function bareRepo(path: string) {
  spawnSync("git", ["init", "--bare", "-q", path]);
  const seed = mkdtempSync("/tmp/tmx-seed.");
  git(seed, "init", "-q", "-b", "main");
  git(seed, "commit", "-q", "--allow-empty", "-m", "seed");
  git(seed, "push", "-q", path, "HEAD:main");
  rmSync(seed, { recursive: true, force: true });
}
