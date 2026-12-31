// Tests #command-registry (loadouts/herdr/.loadout/lib/registry.ts) for
// herdr-commands. It parses the registry, validates steps, expands answers into
// arguments, and checks whether a prompt is skipped. The registry (commands.tmpl,
// rendered by the real chezmoi) has to open the sessions with bench, and save a
// space's layout.
// Run: loadout bun test tests/command-registry.test.ts
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expandStepsArgs, parseRegistryFile, probeStep, quote, resolveSkipArgs, validateAnswers, validateStepsSpec, type StepsSpec } from "#command-registry";
import { REPO } from "./command-fixture.ts";

const WORK = realpathSync(mkdtempSync(join(tmpdir(), "command-registry-test-")));
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

const SPEC: StepsSpec = {
  prompts: [
    { id: "name", ask: "Name" },
    { id: "color", choose: "Color", from: ["red", "dark blue"], skipIf: ["--color-of", "$name"] },
  ],
  args: [{ flag: "-c", value: "$color" }, "--", "$name"],
};
const line = (spec: unknown) => `Paint\tpaints\tpaint\tsteps\t${typeof spec === "string" ? spec : JSON.stringify(spec)}`;

describe("parseRegistryFile", () => {
  test("lines without steps: fields, modes, comments and blank lines skipped", () => {
    const text = ["# comment", "", "  # indented", "Plain\tdoes a thing", "Quick\tfast\trun-quick\tno-args", "Ask\tasks\tdo-it\t\tWorktree name|Branch name", "Both\tx\t\tno-args\tOne"].join("\n");
    expect(parseRegistryFile(text, "f")).toEqual([
      { name: "Plain", description: "does a thing", command: "Plain", mode: "args", questions: [] },
      { name: "Quick", description: "fast", command: "run-quick", mode: "no-args", questions: [] },
      { name: "Ask", description: "asks", command: "do-it", mode: "ask", questions: ["Worktree name", "Branch name"] },
      { name: "Both", description: "x", command: "Both", mode: "ask", questions: ["One"] },
    ]);
  });
  test("steps: the JSON is read whole, '|' in it included", () => {
    const spec = { prompts: [{ id: "a", choose: "A|B", from: ["x|y"] }], args: ["$a"] };
    expect(parseRegistryFile(line(spec), "f")).toEqual([{ name: "Paint", description: "paints", command: "paint", mode: "steps", ...spec }] as never);
    expect(parseRegistryFile(line(SPEC).replace("\tpaint\t", "\t\t"), "f")[0]!.command).toBe("Paint");
  });
  test("a malformed steps line: an error with its file and line, never free arguments", () => {
    for (const bad of ["", "{", "Name|Color", "[]", "null"]) expect(() => parseRegistryFile(`# one\n\n${line(bad)}\n`, "/w/commands")).toThrow("/w/commands:3: steps");
    expect(() => parseRegistryFile("Paint\tpaints\tpaint\tsteps", "f")).toThrow("f:1: steps");
  });
});

describe("validateStepsSpec refuses", () => {
  const name = { id: "name", ask: "Name" };
  const args = ["$name"];
  test.each([
    ["no prompts", { prompts: [], args }, '"prompts"'],
    ["no args", { prompts: [name], args: [] }, '"args"'],
    ["a key it doesn't know", { prompts: [name], args, extra: 1 }, 'unknown "extra"'],
    ["a prompt's key it doesn't know", { prompts: [{ ...name, skipif: ["x"] }], args }, 'unknown "skipif"'],
    ["a prompt that's no object", { prompts: ["name"], args }, "prompt 1: not an object"],
    ["an id twice", { prompts: [name, name], args }, "a second 'name'"],
    ["an id that's no identifier", { prompts: [{ id: "a-b", ask: "A" }], args: ["--"] }, "identifier"],
    ["neither ask nor choose", { prompts: [{ id: "name" }], args }, 'no "ask"'],
    ["both ask and choose", { prompts: [{ ...name, choose: "X", from: ["a"] }], args }, 'unknown "ask"'],
    ["a blank label", { prompts: [{ id: "name", ask: " " }], args }, "label"],
    ["choose without from", { prompts: [{ id: "name", choose: "X" }], args }, 'no "from"'],
    ["an empty from", { prompts: [{ id: "name", choose: "X", from: [] }], args }, "list of choices"],
    ["a blank choice", { prompts: [{ id: "name", choose: "X", from: ["a", ""] }], args }, "list of choices"],
    ["a choice twice", { prompts: [{ id: "name", choose: "X", from: ["a", "a"] }], args }, "twice"],
    ["an empty skipIf", { prompts: [{ ...name, skipIf: [] }], args }, '"skipIf"'],
    ["a skipIf that isn't words", { prompts: [{ ...name, skipIf: [1] }], args }, '"skipIf"'],
    ["a skipIf on its own prompt", { prompts: [{ ...name, skipIf: ["$name"] }], args }, "not an earlier prompt"],
    ["a skipIf on a later one", { prompts: [{ ...name, skipIf: ["$b"] }, { id: "b", ask: "B" }], args }, "not an earlier prompt"],
    ["a $id inside a word", { prompts: [name], args: ["--n=$name"] }, "whole word"],
    ["an undeclared $id", { prompts: [name], args: ["$nope"] }, "'$nope' is no prompt's"],
    ["a blank flag", { prompts: [name], args: [{ flag: "", value: "$name" }] }, '"flag"'],
    ["a flag's literal value", { prompts: [name], args: [{ flag: "-a", value: "x" }] }, '"value"'],
    ["a flag's undeclared value", { prompts: [name], args: [{ flag: "-a", value: "$nope" }] }, "'$nope' is no prompt's"],
    ["a NUL byte", { prompts: [{ id: "name", ask: "Na\0me" }], args }, "NUL"],
    ["a NUL byte in an argument", { prompts: [name], args: ["a\0"] }, "NUL"],
  ] as [string, unknown, string][])("%s", (_name, spec, error) => {
    expect(() => validateStepsSpec(spec)).toThrow(error);
  });
});

describe("answers", () => {
  test("resolveSkipArgs: each $id replaced as it is, no quoting; a missing answer is an error", () => {
    expect(resolveSkipArgs(SPEC.prompts[1]!, { name: "a b; $(x)" })).toEqual(["--color-of", "a b; $(x)"]);
    expect(resolveSkipArgs(SPEC.prompts[0]!, {})).toEqual([]);
    expect(() => resolveSkipArgs(SPEC.prompts[1]!, {})).toThrow("none for 'name'");
  });
  test("expandStepsArgs: in the spec's order, quoted; a skipped prompt takes its flag with it", () => {
    expect(expandStepsArgs(SPEC, { name: "my fix", color: "dark blue" })).toBe("-c dark\\ blue -- my\\ fix");
    expect(expandStepsArgs(SPEC, { name: "--list" })).toBe("-- --list");
  });
  test("expandStepsArgs: missing, blank, NUL, unknown answers and a choice that isn't one are errors", () => {
    expect(() => expandStepsArgs(SPEC, { color: "red" })).toThrow("none for 'name'");
    expect(() => expandStepsArgs(SPEC, { name: " " })).toThrow("blank");
    expect(() => expandStepsArgs(SPEC, { name: "a\0" })).toThrow("NUL");
    expect(() => expandStepsArgs(SPEC, { name: "a", color: "green" })).toThrow("'green' isn't one of color's: red, dark blue");
    expect(() => expandStepsArgs(SPEC, { name: "a", other: "b" })).toThrow("no prompt 'other'");
    expect(() => expandStepsArgs({ ...SPEC, args: ["$color"] }, { name: "a" })).toThrow("none for 'color'");
    for (const bad of [null, [], "x", { name: 1 }]) expect(() => validateAnswers(SPEC.prompts, bad)).toThrow("answers:");
  });
  test("quote: one zsh word", () => {
    for (const s of ["", "a b", "it's", "$(x) `y` *", "tab\there", "né", "-- x"])
      expect(Bun.spawnSync(["zsh", "-fc", `print -rn -- ${quote(s)}`], { stdout: "pipe" }).stdout.toString()).toBe(s);
  });
});

describe("probeStep", () => {
  const bin = join(WORK, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "paint"), '#!/bin/sh\ncase "$2" in known) echo "red" ;; new) exit 1 ;; odd) exit 3 ;; *) echo "bad state: $2" >&2; exit 2 ;; esac\n');
  chmodSync(join(bin, "paint"), 0o755);
  const probe = (name: string, command = "paint") => {
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
      return probeStep(command, SPEC.prompts[1]!, { name });
    } finally {
      process.env.PATH = path;
    }
  };
  test("0 skips with what it printed, 1 asks, no skipIf asks without running anything", () => {
    expect(probe("known")).toEqual({ skip: true, reason: "red" });
    expect(probe("new")).toEqual({ skip: false });
    expect(probeStep("no such; command", SPEC.prompts[0]!, {})).toEqual({ skip: false });
  });
  test("any other exit, a missing command, or one that's a command line is an error", () => {
    expect(() => probe("a; b")).toThrow("bad state: a; b");
    expect(() => probe("odd")).toThrow("paint --color-of odd exited 3");
    expect(() => probe("known", "no-such-command")).toThrow("no-such-command: command not found");
    expect(() => probe("known", "paint --fast")).toThrow("one program's name");
  });
});

/** The dotfiles' registry, rendered for a machine that has the T2 sessions or not. */
function dotfilesRegistry(t2Sessions = true) {
  mkdirSync(join(WORK, ".chezmoitemplates/loadout"), { recursive: true });
  writeFileSync(join(WORK, ".chezmoitemplates/loadout/machine"), JSON.stringify({ t2Sessions }));
  const p = Bun.spawnSync(["chezmoi", "execute-template", "--source", WORK], {
    env: { HOME: WORK, PATH: process.env.PATH },
    stdin: readFileSync(join(REPO, "loadouts/herdr/home/private_dot_config/command-palette/commands.tmpl")),
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(p.stderr.toString()).toBe("");
  return parseRegistryFile(p.stdout.toString(), "commands");
}

// A launcher's agents are written in the template, apart from the code that runs them.
test("the dotfiles' registry: both session launchers ask a name, then a new session's agent, one of bench's", () => {
  const entries = dotfilesRegistry();
  for (const [name, home] of [["New dotfiles change", "loadout-hq"], ["New T2 change", "omarchy-t2-hq"]] as const) {
    const { description: _, ...entry } = entries.find((e) => e.name === name)!;
    expect(entry).toEqual({
      name,
      command: "bench-session-open",
      mode: "steps",
      prompts: [
        { id: "name", ask: "Session name" },
        { id: "agent", choose: "Agent", from: ["agy", "claude", "codex"], skipIf: ["--probe", home, "$name"] },
      ],
      args: [home, "$name", { flag: "--agent", value: "$agent" }],
    });
    expect(expandStepsArgs(entry as unknown as StepsSpec, { name: "my-fix", agent: "codex" })).toBe(`${home} my-fix --agent codex`);
    expect(expandStepsArgs(entry as unknown as StepsSpec, { name: "my-fix" })).toBe(`${home} my-fix`);
  }
});

test("the dotfiles' registry: 'New T2 change' is only where data sets t2Sessions, and nothing else changes", () => {
  expect(dotfilesRegistry(false)).toEqual(dotfilesRegistry(true).filter((e) => e.name !== "New T2 change"));
  expect(dotfilesRegistry(false).map((e) => e.name)).toEqual(["New dotfiles change", "Save session layout"]);
});

test("the dotfiles' registry: 'Save session layout' runs at once", () => {
  expect(dotfilesRegistry().find((e) => e.name === "Save session layout")).toMatchObject({ command: "bench-save-layout", mode: "no-args" });
});
