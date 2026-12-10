// Command palette: fuzzy-find a command in the registry, type its arguments,
// and run it. Opened from kitty's overlay (kitty.conf's ctrl+cmd+p, ctrl+alt+p
// on Linux), so it works the same inside tmux or outside it. Like
// kitty-tmux-attach, it runs without a login shell's environment, so it sets
// PATH (brew) and fzf's theme itself.
//
// A command is a zsh function or alias: it runs in `zsh -ic`, which loads
// .zshrc where start-dotfiles-change and the rest are defined. The text typed
// after it is passed as its arguments, as shell words, just as on a command
// line.
//
// The registry is one `name<TAB>description` line per command; '#' comments and
// blank lines are skipped. An optional third field, `<TAB>command`, is what runs
// instead of the name (which is then just a label); the picker doesn't show it.
// An optional fourth field, `<TAB>no-args`, runs the command at once, without
// asking for arguments (leave the third field empty to keep the name:
// `name<TAB>description<TAB><TAB>no-args`). A fifth field, `Question|Question`,
// asks each question on its own (`Question: `), as Rex's palette does with one
// titled input each, and passes the answers as the arguments, one word each, in
// that order; it comes before the fourth field. Every answer is needed: an empty
// one or Ctrl-C closes the palette without running.
// COMMAND_PALETTE_COMMANDS points at another file. `<registry>.local`, in no
// repo, adds one machine's own commands (the work laptop's child repo deploys
// its there).
import { existsSync, accessSync, constants as fs, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { gum } from "#gum";
import { fzfEnv } from "#fzf";

const HOME = process.env.HOME ?? "";
const CONFIG = process.env.XDG_CONFIG_HOME || `${HOME}/.config`;
const registry = process.env.COMMAND_PALETTE_COMMANDS || `${CONFIG}/command-palette/commands`;

const readable = (path: string) => {
  try {
    accessSync(path, fs.R_OK);
    return true;
  } catch {
    return false;
  }
};

/**
 * argv on this terminal, with this process's environment as it is now (never
 * the one bun started with: it holds loadout's BUN_BE_BUN, which would turn a
 * loadout started below into bun). Its exit status, 128 + the signal's
 * number when one ended it. Ctrl-C is the program's meanwhile, as in a shell.
 */
async function run(argv: string[]) {
  const ignore = () => {};
  process.on("SIGINT", ignore);
  try {
    const p = Bun.spawn(argv, { env: process.env, stdio: ["inherit", "inherit", "inherit"] });
    const code = await p.exited;
    const signal = p.signalCode;
    return signal ? 128 + (typeof signal === "number" ? signal : constants.signals[signal]) : code;
  } finally {
    process.off("SIGINT", ignore);
  }
}

/** One line typed on the terminal, after prompt. */
async function waitForEnter(prompt: string) {
  process.stdout.write(prompt);
  for await (const _ of console) break;
}

/**
 * PATH as a login shell would have it, plus ~/.local/bin and brew's. macOS: a
 * login shell starts from path_helper's PATH (/etc/paths and paths.d, e.g.
 * /usr/local/bin, where Docker Desktop links docker). kitty's overlay gets
 * only launchd's bare PATH and the `zsh -ic` below is not a login shell, so
 * without this the command would not find docker and the like. brew's prefix
 * is brew-prefix.sh's, the one place that decides it. One sh for both.
 */
function loginPath() {
  const p = Bun.spawnSync(
    ["sh", "-c", '[ ! -x /usr/libexec/path_helper ] || eval "$(/usr/libexec/path_helper -s)"; . "$1"; printf %s "$HOME/.local/bin:$BREW_PREFIX/bin:$PATH"', "sh", `${HOME}/.local/lib/brew-prefix.sh`],
    { env: process.env, stderr: "inherit" },
  );
  if (!p.success) throw new Error(`command-palette: can't set PATH (exit ${p.exitCode})`);
  return p.stdout.toString();
}

/**
 * gum confirm's colors, to match the fzf picker before it. Omarchy exports its
 * theme's GUM_* to every process (gum_env.lua, through Hyprland), each with a
 * solid background that shows as a dark box on kitty's transparent one and
 * doesn't follow the terminal's light or dark theme. These replace them: no
 * background but the selected button's, Tokyo Night's blue0, a step brighter
 * than fzf's bg+ so it stands out on a transparent background. gum's key-hint
 * footer is hidden: its dim grays are fixed in gum and unreadable there.
 */
function confirmTheme() {
  const appearance = Bun.which("appearance-is-dark", { PATH: process.env.PATH ?? "" }) ?? `${HOME}/.local/bin/appearance-is-dark`;
  const light = existsSync(appearance) && Bun.spawnSync([appearance], { env: process.env }).exitCode !== 0;
  const colors = light
    ? { PROMPT_FOREGROUND: "#2e7de9", SELECTED_FOREGROUND: "#e1e2e7", SELECTED_BACKGROUND: "#7890dd", UNSELECTED_FOREGROUND: "#6172b0" }
    : { PROMPT_FOREGROUND: "#7aa2f7", SELECTED_FOREGROUND: "#ffffff", SELECTED_BACKGROUND: "#3d59a1", UNSELECTED_FOREGROUND: "#a9b1d6" };
  Object.assign(process.env, { GUM_CONFIRM_PROMPT_BACKGROUND: "", GUM_CONFIRM_UNSELECTED_BACKGROUND: "", GUM_CONFIRM_SHOW_HELP: "false" });
  for (const [k, v] of Object.entries(colors)) process.env[`GUM_CONFIRM_${k}`] = v;
}

/**
 * The registry's commands as the picker shows them: a table, the names padded to
 * the longest so the descriptions line up, each column in its own color (the
 * terminal's blue and green, so they follow its theme). A line is the display
 * text, then the name, how it asks for arguments (`args`, `no-args`, or
 * `ask:Question|Question` for a line with questions) and the command line (empty
 * when the line has none), by tabs: the picker shows the first field only, and
 * what it returns says what was picked without parsing the display text.
 */
function list() {
  const files = [registry, ...(readable(`${registry}.local`) ? [`${registry}.local`] : [])];
  const rows = files
    .flatMap((f) => readFileSync(f, "utf8").split("\n"))
    .filter((line) => !/^\s*(#|$)/.test(line))
    .map((line) => {
      const [name = "", desc = "", cmd = "", noArgs = "", questions = ""] = line.split("\t");
      return { name, desc, cmd, mode: questions ? `ask:${questions}` : noArgs === "no-args" ? "no-args" : "args" };
    });
  const width = Math.max(0, ...rows.map((r) => r.name.length));
  return rows.map((r) => `\x1b[1;34m${r.name.padEnd(width)}\x1b[0m  \x1b[32m${r.desc}\x1b[0m\t${r.name}\t${r.mode}\t${r.cmd}\n`).join("");
}

/** s as one zsh word, as bash's printf %q quotes it. */
function quote(s: string) {
  if (s === "") return "''";
  if (/[\x00-\x1f\x7f]/.test(s)) {
    const esc: Record<string, string> = { "\n": "\\n", "\t": "\\t", "\r": "\\r", "\\": "\\\\", "'": "\\'" };
    return `$'${s.replace(/[\x00-\x1f\x7f\\']/g, (c) => esc[c] ?? `\\${c.charCodeAt(0).toString(8).padStart(3, "0")}`)}'`;
  }
  return s.replace(/[^A-Za-z0-9_./:@%+=,\-\u0080-￿]/g, "\\$&");
}

let scratch: string | undefined;
process.on("exit", () => scratch && rmSync(scratch, { recursive: true, force: true }));

/**
 * One line edited with zsh's vared, not a readline of bun's: zsh's line editor
 * and key bindings (ctrl+arrows), as on a command line. vared draws to stdout,
 * so the typed line goes to a temp file instead of being captured. On Esc or
 * Ctrl-C vared fails, nothing is written: undefined, and the palette closes.
 */
async function vared(script: string, prompt: string) {
  scratch ??= mkdtempSync(join(tmpdir(), "command-palette-"));
  const file = join(scratch, "line");
  rmSync(file, { force: true });
  if ((await run(["zsh", "-ic", script, "_", prompt, file])) !== 0) return;
  return existsSync(file) ? readFileSync(file, "utf8").replace(/\n+$/, "") : "";
}

/**
 * Runs the command line with its arguments, then exits with its status: a
 * failing command leaves its message on screen until a key closes the
 * overlay. TMUX is unset: with it set, tmux-goto would switch the most
 * recently used client, which can be another kitty tab (see
 * kitty-tmux-attach). Unset here, a session it attaches to is attached.
 */
async function finish(name: string, commandLine: string, args: string): Promise<never> {
  delete process.env.TMUX;
  const status = await run(["zsh", "-ic", `${commandLine} ${args}`]);
  if (status !== 0) await waitForEnter(`\n${name} exited ${status}; press enter to close `);
  process.exit(status);
}

async function main() {
  process.env.PATH = loginPath();
  if (!readable(registry)) {
    console.error(`command-palette: no registry at ${registry}`);
    await waitForEnter("press enter to close ");
    process.exit(1);
  }

  // Esc or Ctrl-C in the picker closes the palette.
  const picker = Bun.spawn(["fzf", "--ansi", "--delimiter=\t", "--with-nth=1", "--prompt=command> ", "--header=enter: pick"], {
    env: await fzfEnv(),
    stdin: new Blob([list()]),
    stdout: "pipe",
    stderr: "inherit",
  });
  const choice = await new Response(picker.stdout).text();
  if ((await picker.exited) !== 0) process.exit(0);
  const [, name = "", mode = "", line = ""] = choice.replace(/\n.*$/s, "").split("\t");
  // The command line is the registry's third field when the line has one, else the name.
  const commandLine = line || name;

  // Questions: each answer is edited as the free-form arguments are below
  // (vared) and becomes one word, quoted for zsh.
  if (mode.startsWith("ask:")) {
    const answers: string[] = [];
    for (const question of mode.slice("ask:".length).split("|")) {
      const answer = await vared('typeset answer=; vared -p "$1: " answer && print -r -- "$answer" >|"$2"', question);
      if (!answer) process.exit(0);
      answers.push(quote(answer));
    }
    await finish(name, commandLine, answers.join(" "));
  }

  // Yes/No question, as gum's confirm. Ctrl-C closes the palette (130); Esc is
  // gum's 'No', so it runs the command with no arguments. A no-args entry skips
  // it, as a No.
  let answer = 1;
  if (mode !== "no-args") {
    confirmTheme();
    answer = (await gum(["confirm", "Enter arguments for this command?"])).code;
  }
  let args = "";
  if (answer === 0) {
    const typed = await vared('typeset args=; vared -p "$1 " args && print -r -- "$args" >|"$2"', name);
    if (typed === undefined) process.exit(0);
    args = typed;
  } else if (answer !== 1) {
    process.exit(0);
  }
  await finish(name, commandLine, args);
}

if (import.meta.main) await main();
