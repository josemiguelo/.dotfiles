// Tests loadouts/herdr/.loadout/bin/herdr-agent-context.ts: Herdr-only gating,
// output shapes for agy/claude/codex/gemini, Claude's 10k-char chunking and
// overflow notice, minimal-PATH resolution (~/.local/bin and brew-prefix.sh),
// and clear errors when a manual or skill is missing.
// Run: loadout bun test tests/herdr-agent-context.test.ts
import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { command } from "./command-fixture.ts";

const dirs: string[] = [];

function makeFixture({
  skill = "---\nname: herdr-core\n---\n\nCustom herdr-core body.\n",
  hcText = "# hc manual\n" + Array.from({ length: 240 }, (_, i) => `hc line ${i + 1}: ${"x".repeat(80)}`).join("\n") + "\n",
  appText = "# herdr-app manual\n" + Array.from({ length: 160 }, (_, i) => `app line ${i + 1}: ${"y".repeat(80)}`).join("\n") + "\n",
  binDir = "local",
}: {
  skill?: string | null;
  hcText?: string | null;
  appText?: string | null;
  binDir?: "local" | "brew";
} = {}) {
  const root = mkdtempSync(`${tmpdir()}/herdr-agent-context-`);
  dirs.push(root);
  const home = `${root}/home`;
  const targetBin = binDir === "local" ? `${home}/.local/bin` : `${root}/brew/bin`;
  mkdirSync(targetBin, { recursive: true });
  if (binDir === "brew") {
    mkdirSync(`${home}/.local/lib`, { recursive: true });
    writeFileSync(`${home}/.local/lib/brew-prefix.sh`, `BREW_PREFIX='${root}/brew'\n`);
  }
  if (skill !== null) {
    mkdirSync(`${home}/.agents/skills/herdr-core`, { recursive: true });
    writeFileSync(`${home}/.agents/skills/herdr-core/SKILL.md`, skill);
  }
  const writeFake = (name: string, body: string) => {
    const file = `${root}/${name}.txt`;
    writeFileSync(file, body);
    const bin = `${targetBin}/${name}`;
    writeFileSync(
      bin,
      `#!/bin/sh\nif [ "$1" = "--skill" ]; then cat '${file}'; exit 0; fi\necho "unexpected args: $*" >&2; exit 2\n`,
    );
    chmodSync(bin, 0o755);
  };
  if (hcText !== null) writeFake("hc", hcText);
  if (appText !== null) writeFake("herdr-app", appText);
  return { root, home };
}

function run(home: string, args: string[], env: Record<string, string> = {}, stdin = '{"hookEventName":"SessionStart"}\n') {
  const proc = Bun.spawnSync(command("herdr", "herdr-agent-context", ...args), {
    env: { PATH: "/usr/bin:/bin", HOME: home, ...env },
    stdin: new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("herdr-agent-context", () => {
  test.each([
    ["no mux", {}],
    ["tmux", { TMUX: "/tmp/tmux-1000/default,1,0" }],
    ["kitty", { KITTY_WINDOW_ID: "2" }],
    ["Herdr and kitty markers", { HC_TERMINAL_ID: "t1", KITTY_WINDOW_ID: "2" }],
    ["nested tmux inside Herdr", { HC_TERMINAL_ID: "t1", TMUX: "/tmp/tmux-1000/default,1,0" }],
  ])("outside Herdr (%s): empty valid replies without reading binaries", (_name, muxEnv) => {
    const { home } = makeFixture({ skill: null, hcText: null, appText: null });
    for (const harness of ["agy", "codex", "gemini"]) {
      const r = run(home, [harness], muxEnv);
      expect(r).toEqual({ code: 0, out: "{}\n", err: "" });
    }
    expect(run(home, ["claude", "1", "8"], muxEnv)).toEqual({ code: 0, out: "", err: "" });
  });

  test("inside Herdr: agy emits three systemMessage injectSteps", () => {
    const { home } = makeFixture();
    const r = run(home, ["agy"], { HC_TERMINAL_ID: "t1" });
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    const json = JSON.parse(r.out);
    expect(json.injectSteps).toHaveLength(3);
    expect(json.injectSteps[0].systemMessage.systemMessage).toContain("Custom herdr-core body.");
    expect(json.injectSteps[1].systemMessage.systemMessage).toContain("hc line 1:");
    expect(json.injectSteps[1].systemMessage.systemMessage).toContain("hc line 240:");
    expect(json.injectSteps[2].systemMessage.systemMessage).toContain("app line 1:");
    expect(json.injectSteps[2].systemMessage.systemMessage).toContain("app line 160:");
  });

  test.each(["codex", "gemini"])("inside Herdr: %s emits SessionStart additionalContext with all three", (harness) => {
    const { home } = makeFixture();
    const r = run(home, [harness], { LOADOUT_MUX: "herdr", TMUX: "nested" });
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    const json = JSON.parse(r.out);
    expect(json.hookSpecificOutput.hookEventName).toBe("SessionStart");
    const ctx: string = json.hookSpecificOutput.additionalContext;
    expect(ctx).toContain("Custom herdr-core body.");
    expect(ctx).toContain("hc line 1:");
    expect(ctx).toContain("hc line 240:");
    expect(ctx).toContain("app line 1:");
    expect(ctx).toContain("app line 160:");
  });

  test("inside Herdr: claude splits into <10k-char line-bounded chunks and empties unused slots", () => {
    const { home } = makeFixture();
    const outputs: string[] = [];
    for (let slot = 1; slot <= 8; slot++) {
      const r = run(home, ["claude", String(slot), "8"], { HC_TERMINAL_ID: "t1" });
      expect(r.code).toBe(0);
      expect(r.err).toBe("");
      expect(r.out.length).toBeLessThan(10000);
      if (r.out) outputs.push(r.out);
    }
    expect(outputs.length).toBe(6);
    const joined = outputs.join("\n");
    expect(joined).toContain("Custom herdr-core body.");
    expect(joined).toContain("hc line 1:");
    expect(joined).toContain("hc line 240:");
    expect(joined).toContain("app line 1:");
    expect(joined).toContain("app line 160:");
    // Unused slots emit nothing.
    expect(run(home, ["claude", "7", "8"], { HC_TERMINAL_ID: "t1" }).out).toBe("");
    expect(run(home, ["claude", "8", "8"], { HC_TERMINAL_ID: "t1" }).out).toBe("");
  });

  test("inside Herdr: claude warns cleanly if content exceeds configured slots", () => {
    const { home } = makeFixture();
    const r = run(home, ["claude", "3", "3"], { HC_TERMINAL_ID: "t1" });
    expect(r.code).toBe(0);
    expect(r.out.length).toBeLessThan(10000);
    expect(r.out).toContain("herdr-agent-context: truncated");
    expect(r.err).toContain("needed 6 slots (have 3)");
  });

  test("resolves binaries via ~/.local/lib/brew-prefix.sh when absent from PATH and ~/.local/bin", () => {
    const { home } = makeFixture({ binDir: "brew" });
    const r = run(home, ["codex"], { HC_TERMINAL_ID: "t1" });
    expect(r.code).toBe(0);
    const ctx: string = JSON.parse(r.out).hookSpecificOutput.additionalContext;
    expect(ctx).toContain("hc line 240:");
    expect(ctx).toContain("app line 160:");
  });

  test("fails with clear message when skill or CLI is missing inside Herdr", () => {
    const noSkill = makeFixture({ skill: null });
    const r1 = run(noSkill.home, ["agy"], { HC_TERMINAL_ID: "t1" });
    expect(r1.code).toBe(1);
    expect(r1.err).toContain("herdr-core-skill");

    const noApp = makeFixture({ appText: null });
    const r2 = run(noApp.home, ["agy"], { HC_TERMINAL_ID: "t1" });
    expect(r2.code).toBe(1);
    expect(r2.err).toContain("herdr-app not found");
  });

  test("bad arguments exit 1 with usage", () => {
    const { home } = makeFixture();
    expect(run(home, []).code).toBe(1);
    expect(run(home, ["claude"]).code).toBe(1);
    expect(run(home, ["claude", "9", "8"]).code).toBe(1);
    expect(run(home, ["agy", "extra"]).code).toBe(1);
  });
});
