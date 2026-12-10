// Tests command-palette (loadouts/command-palette/.loadout/bin) end to end:
// the registry is read, the picked command gets the typed text as its
// arguments, a line's questions are asked one by one, TMUX is unset before
// zsh runs it, and a failure is held on screen. fzf, gum and zsh are fakes on
// a throwaway $HOME's ~/.local/bin, which the palette puts first on PATH, so
// no real picker or tmux session opens. It starts from a bare environment,
// as kitty's overlay does.
// Run: loadout bun test tests/command-palette.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command, REPO } from "./command-fixture.ts";

const FIX = realpathSync(mkdtempSync(join(tmpdir(), "command-palette-test-")));
afterAll(() => rmSync(FIX, { recursive: true, force: true }));
for (const d of [".local/bin", ".local/lib", ".config/fzf", ".config/command-palette"]) mkdirSync(`${FIX}/${d}`, { recursive: true });
copyFileSync(join(REPO, "loadouts/homebrew/home/private_dot_local/lib/brew-prefix.sh"), `${FIX}/.local/lib/brew-prefix.sh`);
writeFileSync(`${FIX}/.config/fzf/theme.sh`, "# theme stub\n");

// The registry the cases use (the real one is a template, rendered per machine).
const REGISTRY = `${FIX}/registry`;
writeFileSync(REGISTRY, "# comment\n\nstart-dotfiles-change\ta new dotfiles session\n");

const fake = (name: string, body: string) => {
  writeFileSync(`${FIX}/.local/bin/${name}`, `#!/usr/bin/env bash\n${body}`);
  chmodSync(`${FIX}/.local/bin/${name}`, 0o755);
};
// Fake fzf: records what it was given, then prints the first line matching
// $FAKE_PICK (the first line when unset), or fails when FAKE_CANCEL is set.
fake("fzf", `cat >"$FZF_INPUT"
[[ -z "\${FAKE_CANCEL:-}" ]] || exit 130
grep -m1 -F -- "\${FAKE_PICK:-}" "$FZF_INPUT"
`);
// Fake gum: logs its command line to $GUM_LOG and exits with $FAKE_GUM_STATUS
// (0 for Yes, 1 for No, 130 for Ctrl-C).
fake("gum", `printf '%s\\n' "$*" >"$GUM_LOG"
exit "\${FAKE_GUM_STATUS:-0}"
`);
// Fake zsh: the argument prompt (a `vared` call) logs its command line to
// $ZSH_PROMPT_LOG, reads the typed line from stdin, and writes it to the file
// the palette passed last, as the real prompt does; with stdin at its end it
// fails, as vared does on Ctrl-C. Any other call logs whether TMUX is set and
// the command line it got, then exits with $FAKE_ZSH_STATUS.
fake("zsh", `if [[ "$*" == *'vared -p'* ]]; then
  printf '%s\\n' "$*" >>"$ZSH_PROMPT_LOG"
  IFS= read -r line || exit 1
  printf '%s\\n' "$line" >"\${@: -1}"
  exit 0
fi
printf '%s\\n' "$PATH" >"$ZSH_PATH_LOG"
printf '%s|%s\\n' "\${TMUX:-unset}" "$*" >>"$ZSH_LOG"
exit "\${FAKE_ZSH_STATUS:-0}"
`);

const cat = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").replace(/\n$/, "") : "");
const zshLog = () => cat(`${FIX}/zsh.log`);
const promptLog = () => cat(`${FIX}/prompt.log`);
const gumLog = () => cat(`${FIX}/gum.log`);

/** The palette with stdin typed in; its output (stdout and stderr) and status. */
function palette(stdin: string, extra: Record<string, string> = {}, registry = REGISTRY) {
  for (const log of ["zsh.log", "prompt.log", "gum.log"]) writeFileSync(`${FIX}/${log}`, "");
  const p = Bun.spawnSync(command("command-palette", "command-palette"), {
    env: {
      HOME: FIX,
      PATH: "/usr/bin:/bin",
      XDG_CONFIG_HOME: `${FIX}/.config`,
      COMMAND_PALETTE_COMMANDS: registry,
      FZF_INPUT: `${FIX}/fzf.in`,
      ZSH_LOG: `${FIX}/zsh.log`,
      ZSH_PROMPT_LOG: `${FIX}/prompt.log`,
      ZSH_PATH_LOG: `${FIX}/path.log`,
      GUM_LOG: `${FIX}/gum.log`,
      TMUX: "/fake/tmux,1,0",
      ...extra,
    },
    stdin: new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
  });
  return { status: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

const pick = (name: string, extra: Record<string, string> = {}) => ({ FAKE_PICK: name, ...extra });

describe("command-palette", () => {
  test("picked command runs with the typed text as arguments, TMUX unset; exits 0", () => {
    const r = palette("hello world\n", pick("start-dotfiles-change"));
    expect(zshLog()).toBe("unset|-ic start-dotfiles-change hello world");
    expect(r.status).toBe(0);
    // The argument prompt is zsh's vared (its line editor and key bindings),
    // with the picked name as its prompt.
    expect(promptLog()).toContain('vared -p "$1 " args');
    expect(promptLog()).toContain(" _ start-dotfiles-change ");
  });

  // The command's PATH has what a login shell would add on macOS
  // (/usr/local/bin, where docker is linked), though the palette starts from
  // launchd's bare PATH.
  test.skipIf(!existsSync("/usr/libexec/path_helper"))("PATH includes path_helper's entries (/usr/local/bin)", () => {
    palette("x\n", pick("start-dotfiles-change"));
    expect(`:${cat(`${FIX}/path.log`)}:`).toContain(":/usr/local/bin:");
  });

  test("picker lists the registry's commands only", () => {
    palette("\n", pick("start-dotfiles-change"));
    expect(cat(`${FIX}/fzf.in`).split("\n").map((l) => l.split("\t")[1])).toEqual(["start-dotfiles-change"]);
  });

  describe("the picker's table", () => {
    const table = `${FIX}/table`;
    writeFileSync(table, "short\tdoes a thing\nmuch-longer-name\tother thing\tnvim -c Foo\n");
    test("names padded to the longest: descriptions start in the same column, each column in its own color", () => {
      palette("\n", pick("short"), table);
      const shown = cat(`${FIX}/fzf.in`).split("\n").map((l) => l.split("\t")[0]);
      const plain = shown.map((s) => s.replace(/\x1b\[[0-9;]*m/g, ""));
      expect(new Set(plain.map((p) => (p.includes("does") ? p.indexOf("does") : p.indexOf("other")))).size).toBe(1);
      expect(shown[0]).toMatch(/\x1b\[1;34mshort.*\x1b\[32mdoes/);
    });
    // What the picker returns says what was picked: the name, and the command
    // line of a line that has one.
    test("a picked table row runs its command line", () => {
      palette("x\n", pick("much-longer"), table);
      expect(zshLog()).toBe("unset|-ic nvim -c Foo x");
    });
    test("a picked table row without a command line runs its name", () => {
      palette("x\n", pick("short"), table);
      expect(zshLog()).toBe("unset|-ic short x");
    });
  });

  test("empty input runs the command with no arguments", () => {
    palette("\n", pick("start-dotfiles-change"));
    expect(zshLog()).toBe("unset|-ic start-dotfiles-change ");
  });

  test("the arguments question is gum's plain Yes/No confirm", () => {
    palette("x\n", pick("start-dotfiles-change"));
    expect(gumLog()).toBe("confirm Enter arguments for this command?");
  });

  test("No: the command runs with no arguments, and no prompt opens", () => {
    palette("ignored\n", pick("start-dotfiles-change", { FAKE_GUM_STATUS: "1" }));
    expect(zshLog()).toBe("unset|-ic start-dotfiles-change ");
    expect(promptLog()).toBe("");
  });

  test("Ctrl-C at the question (gum exits 130): nothing runs, and the palette exits 0", () => {
    const r = palette("x\n", pick("start-dotfiles-change", { FAKE_GUM_STATUS: "130" }));
    expect(zshLog()).toBe("");
    expect(r.status).toBe(0);
  });

  test("a custom registry: the name before the tab runs, not the description", () => {
    writeFileSync(`${FIX}/custom`, "# comment\n\nalpha\tfirst thing\nbeta\tsecond thing\n");
    palette("x\n", pick("beta"), `${FIX}/custom`);
    expect(zshLog()).toBe("unset|-ic beta x");
  });

  test("a third field runs instead of the name, which still labels the argument prompt", () => {
    writeFileSync(`${FIX}/labelled`, "My Label\tdoes a thing\tnvim -c Foo\n");
    palette("x\n", pick("Label"), `${FIX}/labelled`);
    expect(zshLog()).toBe("unset|-ic nvim -c Foo x");
    expect(promptLog()).toContain(" _ My Label ");
  });

  describe("a no-args fourth field: no question, no prompt, the command runs at once", () => {
    const noargs = `${FIX}/noargs`;
    writeFileSync(noargs, "quick\tno questions\t\tno-args\nlabelled\tno questions\tnvim -c Bar\tno-args\n");
    test("by its name", () => {
      palette("ignored\n", pick("quick"), noargs);
      expect(zshLog()).toBe("unset|-ic quick ");
      expect(gumLog()).toBe("");
      expect(promptLog()).toBe("");
    });
    test("by its command line", () => {
      palette("ignored\n", pick("labelled"), noargs);
      expect(zshLog()).toBe("unset|-ic nvim -c Bar ");
    });
  });

  // A fifth field: each question is asked on its own, titled, before any
  // Yes/No; the answers are the arguments, one word each (quoted), in that
  // order. It wins over a no-args fourth field, as in Rex's palette.
  describe("questions", () => {
    const asks = `${FIX}/asks`;
    writeFileSync(asks, "Boot\tmake one\tbootstrap\t\tWorktree name|Branch name\nNamed\tasks\tsdc\tno-args\tSession name\n");
    test("the answers are the arguments, one word each, one titled vared prompt each, in order; no Yes/No", () => {
      palette("my tree\nfeature/x\n", pick("Boot"), asks);
      expect(zshLog()).toBe("unset|-ic bootstrap my\\ tree feature/x");
      expect(gumLog()).toBe("");
      expect(promptLog()).toMatch(/vared -p "\$1: " answer.* _ Worktree name .*\n.* _ Branch name /);
    });
    test("an empty answer runs nothing, and isn't a failure", () => {
      const r = palette("my-tree\n\n", pick("Boot"), asks);
      expect(zshLog()).toBe("");
      expect(r.status).toBe(0);
    });
    test("Ctrl-C at one runs nothing", () => {
      palette("my-tree\n", pick("Boot"), asks);
      expect(zshLog()).toBe("");
    });
    test("questions win over no-args", () => {
      palette("topic\n", pick("Named"), asks);
      expect(zshLog()).toBe("unset|-ic sdc topic");
    });
  });

  test("Esc in the picker: nothing runs, the palette exits 0", () => {
    const r = palette("x\n", { FAKE_CANCEL: "1" });
    expect(zshLog()).toBe("");
    expect(r.status).toBe(0);
  });

  test("a failing command is held on screen: its status shown, the palette exits with it", () => {
    const r = palette("x\n\n", pick("start-dotfiles-change", { FAKE_ZSH_STATUS: "3" }));
    expect(r.status).toBe(3);
    expect(r.out).toContain("start-dotfiles-change exited 3");
  });

  test("no registry: says so, exits 1", () => {
    const r = palette("\n", {}, `${FIX}/missing`);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`no registry at ${FIX}/missing`);
  });
});
