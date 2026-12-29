// workmux's status-tracking hooks and bundled skills, for every agent whose
// config folder is here, plus a local-bin link for hooks outside brew's PATH.
// workmux can't report it, so check looks for the files it writes, the way it
// finds agents (by config folder), and for a stamp of the workmux version it
// last ran with: an upgrade can change the hooks or skills, so it reruns once.
// A new agent or skill in workmux needs a line here.
// setup asks before each part and only on a terminal, so install runs it in
// one (script) and answers yes.
// It also runs `opencode --version` (to pick OpenCode's plugin), and Omarchy's
// opencode is a lazy mise tool that installs on its first run: on a fresh
// machine that install failed inside setup, which only says "opencode
// --version failed" and fails the whole step. So install runs it once first,
// its errors on screen: OpenCode installs on its own, or the run says why not.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { $, outputOf, read } from "loadout/script";
import { brewPrefix } from "#brew";

const HOME = process.env.HOME!;
// brew's bin: workmux comes from a brew tap, and a new machine's shell
// hasn't run `brew shellenv` yet.
const BREW_BIN = `${await brewPrefix()}/bin`;
const WORKMUX = `${BREW_BIN}/workmux`;
const LINK = `${HOME}/.local/bin/workmux`;
const PATH = `${BREW_BIN}:${process.env.PATH}`;
const env = { ...process.env, PATH };

const SKILLS = ["merge", "rebase", "worktree", "coordinator", "open-pr", "workmux"];
const STAMP = `${process.env.XDG_STATE_HOME || `${HOME}/.local/state`}/workmux-setup/version`;
const CLAUDE = process.env.CLAUDE_CONFIG_DIR || `${HOME}/.claude`;
const PI = `${HOME}/.pi/agent`;
const CODEX = `${HOME}/.codex`;
const COPILOT = process.env.COPILOT_CONFIG_DIR || `${HOME}/.copilot`;
const OPENCODE = process.env.OPENCODE_CONFIG_DIR || `${process.env.XDG_CONFIG_HOME || `${HOME}/.config`}/opencode`;

const has = async (text: string, file: string) => (await read(file)).includes(text);
const skillsMissing = (dir: string) => SKILLS.filter((s) => !existsSync(`${dir}/${s}/SKILL.md`)).map((s) => `missing skill: ${dir}/${s}`);
const workmuxVersion = () => outputOf($`workmux --version`.env(env));

const linkStat = () => {
  try { return lstatSync(LINK); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};

/** What's missing, one line each. */
async function missing() {
  const gaps: string[] = [];
  if (!linkStat()?.isSymbolicLink() || readlinkSync(LINK) !== WORKMUX) gaps.push(`missing or wrong symlink: ${LINK} -> ${WORKMUX}`);
  if (existsSync(CLAUDE)) {
    if (!(await has("workmux set-window-status", `${CLAUDE}/settings.json`))) gaps.push(`missing hooks: ${CLAUDE}/settings.json`);
    gaps.push(...skillsMissing(`${CLAUDE}/skills`));
  }
  if (existsSync(PI)) {
    if (!existsSync(`${PI}/extensions/workmux-status.ts`)) gaps.push(`missing hooks: ${PI}/extensions/workmux-status.ts`);
    gaps.push(...skillsMissing(`${PI}/skills`));
  }
  if (existsSync(CODEX) && !(await has("workmux set-window-status", `${CODEX}/hooks.json`))) {
    gaps.push(`missing hooks: ${CODEX}/hooks.json`);
  }
  if (existsSync(COPILOT) && !existsSync(`${COPILOT}/hooks/workmux-status.json`)) {
    gaps.push(`missing hooks: ${COPILOT}/hooks/workmux-status.json`);
  }
  if (existsSync(OPENCODE)) {
    // workmux has moved its plugin between versions (plugin/workmux-status.ts,
    // plugins/workmux-status/, plugins/workmux-status.ts): any will do.
    const plugins = ["plugin/workmux-status.ts", "plugins/workmux-status", "plugins/workmux-status.ts"];
    if (!plugins.some((plugin) => existsSync(`${OPENCODE}/${plugin}`))) {
      gaps.push(`missing hooks: ${OPENCODE}/plugins/workmux-status.ts`);
    }
    gaps.push(...skillsMissing(`${OPENCODE}/skills`));
  }
  const version = await workmuxVersion();
  if ((await read(STAMP)).trim() !== version) gaps.push(`last set up by another workmux than ${version}`);
  return gaps;
}

// macOS's script refuses a socket for its input, which is what Bun's "pipe" is,
// so a shell's own pipe feeds it ($1: a folder for the marker, $2: the command).
// The pipe stays open until script is gone: closed earlier, the terminal gets
// its end of input before the answers are read. Nothing is written afterwards,
// which would fail script.
const MAC_TERMINAL = `done=$1/done
{ printf 'y\\n%.0s' 1 2 3 4 5 6 7 8 9 10; while [ ! -e "$done" ]; do sleep 1; done; } |
  { script -q /dev/null sh -c "$2"; code=$?; : >"$done"; exit "$code"; }`;

async function onMacTerminal(command: string) {
  const dir = mkdtempSync(`${tmpdir()}/workmux-setup-`);
  try {
    return await Bun.spawn(["sh", "-c", MAC_TERMINAL, "sh", dir, command], { env, stdin: "ignore", stdout: "inherit", stderr: "inherit" }).exited;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function onLinuxTerminal(command: string) {
  const proc = Bun.spawn(["script", "-q", "-e", "-c", command, "/dev/null"], { env, stdin: "pipe", stdout: "inherit", stderr: "inherit" });
  proc.stdin.write("y\n".repeat(10));
  proc.stdin.end();
  return proc.exited;
}

/** `workmux setup` asks before each part and only on a terminal: run in one (script), every question answered yes. */
async function setupInTerminal() {
  const command = "workmux setup --hooks --skills";
  const code = await (process.platform === "darwin" ? onMacTerminal(command) : onLinuxTerminal(command));
  if (code !== 0) throw new Error(`workmux setup failed (exit ${code})`);
}

export const check = async () => (await missing()).length === 0;

export async function install() {
  if (!existsSync(WORKMUX)) throw new Error(`workmux is missing: ${WORKMUX}`);
  mkdirSync(dirname(LINK), { recursive: true });
  const link = linkStat();
  if (link && !link.isSymbolicLink()) throw new Error(`refusing to replace non-symlink: ${LINK}`);
  if (link && readlinkSync(LINK) !== WORKMUX) rmSync(LINK);
  if (!linkStat()) symlinkSync(WORKMUX, LINK);
  if (Bun.which("opencode", { PATH })) {
    console.warn("workmux-setup: OpenCode first (Omarchy installs it on first use)");
    const code = await Bun.spawn(["opencode", "--version"], { env, stdout: "ignore", stderr: "inherit" }).exited;
    if (code !== 0) throw new Error("opencode --version failed: workmux setup can't pick its plugin");
  }
  await setupInTerminal();
  mkdirSync(dirname(STAMP), { recursive: true });
  writeFileSync(STAMP, `${await workmuxVersion()}\n`);
  const left = await missing();
  if (left.length > 0) throw new Error(`workmux setup left these out:\n${left.join("\n")}`);
}
