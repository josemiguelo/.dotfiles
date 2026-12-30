// Emits Herdr's startup context (the herdr-core skill, `hc --skill` and
// `herdr-app --skill`) for a coding agent's SessionStart hook, only when the
// terminal is inside Herdr (`#mux` resolves to `herdr`). Outside Herdr (tmux,
// nested tmux-in-Herdr, kitty, plain shell) it emits an empty valid hook answer.
//
//   herdr-agent-context agy
//   herdr-agent-context claude <index> [slots]
//   herdr-agent-context codex
//   herdr-agent-context gemini
//
// Claude Code caps each hook's output at 10,000 characters, so its SessionStart
// config registers numbered slots (`claude 1 8` .. `claude 8 8`) that each emit
// one line-bounded chunk (<= 8,500 chars) or nothing once the chunks run out.
import { existsSync, readFileSync } from "node:fs";
import { MuxError, resolveMux } from "#mux";

const DEFAULT_CLAUDE_SLOTS = 8;
const CLAUDE_BODY_LIMIT = 8400;
const CLAUDE_MAX_CHARS = 9500;

const USAGE = "usage: herdr-agent-context <agy|codex|gemini> | herdr-agent-context claude <index> [slots]";

type Target =
  | { harness: "agy" }
  | { harness: "codex" }
  | { harness: "gemini" }
  | { harness: "claude"; index: number; slots: number };

const HEADER =
  "Herdr startup context (this terminal is inside Herdr; `mux-which` is `herdr`). " +
  "The `herdr-core` skill, `hc --skill` manual, and `herdr-app --skill` manual are already loaded below; " +
  "do not re-run `mux-which`, `hc --skill`, or `herdr-app --skill`.";

/** Parses argv into the target harness; throws usage on anything else. */
function parse(args: string[]): Target {
  const [harness, a, b, ...rest] = args;
  if (harness === "agy" || harness === "codex" || harness === "gemini") {
    if (a !== undefined) throw new Error(USAGE);
    return { harness };
  }
  if (harness === "claude" && a !== undefined && rest.length === 0) {
    const index = Number(a);
    const slots = b === undefined ? DEFAULT_CLAUDE_SLOTS : Number(b);
    if (!Number.isInteger(index) || index < 1 || !Number.isInteger(slots) || slots < index) {
      throw new Error(USAGE);
    }
    return { harness: "claude", index, slots };
  }
  throw new Error(USAGE);
}

/** True only when this terminal is Herdr's (and not tmux nested inside it). */
function inHerdr(): boolean {
  try {
    return resolveMux() === "herdr";
  } catch (error) {
    if (error instanceof MuxError) return false;
    throw error;
  }
}

/** Homebrew's bin directory from the deployed brew-prefix.sh, when present. */
function brewBin(home: string): string | undefined {
  const script = `${home}/.local/lib/brew-prefix.sh`;
  if (!existsSync(script)) return undefined;
  const proc = Bun.spawnSync(["sh", "-c", '. "$1"; printf %s "$BREW_PREFIX"', "sh", script], {
    env: process.env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  });
  const prefix = proc.exitCode === 0 ? proc.stdout.toString().trim() : "";
  return prefix ? `${prefix}/bin` : undefined;
}

/** Resolves a CLI on PATH, ~/.local/bin, or Homebrew's bin (for minimal hook PATHs). */
function findBin(name: string, home: string): string {
  const basePath = [process.env.PATH, `${home}/.local/bin`].filter(Boolean).join(":");
  const direct = Bun.which(name, { PATH: basePath });
  if (direct) return direct;
  const brew = brewBin(home);
  if (brew) {
    const fromBrew = Bun.which(name, { PATH: brew });
    if (fromBrew) return fromBrew;
  }
  throw new Error(`${name} not found on PATH or in ${home}/.local/bin`);
}

/** Runs `<bin> --skill` and returns its trimmed text. */
function readCliSkill(name: string, home: string): string {
  const bin = findBin(name, home);
  const proc = Bun.spawnSync([bin, "--skill"], {
    env: process.env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    const detail = proc.stderr.toString().trim() || proc.stdout.toString().trim() || `exit ${proc.exitCode}`;
    throw new Error(`${name} --skill failed: ${detail}`);
  }
  const text = proc.stdout.toString().trim();
  if (!text) throw new Error(`${name} --skill printed nothing`);
  return text;
}

/** Reads the installed herdr-core SKILL.md. */
function readInstalledSkill(home: string): string {
  const path = `${home}/.agents/skills/herdr-core/SKILL.md`;
  let text: string;
  try {
    text = readFileSync(path, "utf8").trim();
  } catch (error: any) {
    if (error?.code === "ENOENT") {
      throw new Error(`herdr-core skill not found at ${path}: run 'loadout script run herdr-core-skill'`);
    }
    throw error;
  }
  if (!text) throw new Error(`${path} is empty`);
  return text;
}

/** Splits text on line boundaries into chunks of at most `maxChars` characters. */
function splitLines(text: string, maxChars: number): string[] {
  const lines = text.split("\n");
  const chunks: string[] = [];
  let current = "";
  for (const line of lines) {
    if (line.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      for (let i = 0; i < line.length; i += maxChars) {
        chunks.push(line.slice(i, i + maxChars));
      }
      continue;
    }
    const next = current ? `${current}\n${line}` : line;
    if (next.length > maxChars) {
      chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** Builds labeled chunks for Claude Code, each comfortably below its 10,000-char cap. */
function claudeChunks(skill: string, hc: string, herdrApp: string): string[] {
  const sections = [
    { label: "herdr-core skill", text: `${HEADER}\n\n${skill}` },
    { label: "hc --skill", text: hc },
    { label: "herdr-app --skill", text: herdrApp },
  ];
  const out: string[] = [];
  for (const { label, text } of sections) {
    const parts = splitLines(text, CLAUDE_BODY_LIMIT);
    parts.forEach((part, i) => {
      const heading =
        parts.length === 1
          ? `[Herdr startup context: ${label}]`
          : `[Herdr startup context: ${label} (part ${i + 1}/${parts.length})]`;
      out.push(`${heading}\n\n${part}`);
    });
  }
  return out;
}

async function main(args: string[]) {
  const target = parse(args);
  // Drain the hook's stdin payload so the calling agent never sees a closed pipe.
  if (!process.stdin.isTTY) await Bun.stdin.text();

  if (!inHerdr()) {
    if (target.harness !== "claude") console.log("{}");
    return;
  }

  const home = process.env.HOME;
  if (!home) throw new Error("HOME is not set");

  const skill = readInstalledSkill(home);
  const hc = readCliSkill("hc", home);
  const herdrApp = readCliSkill("herdr-app", home);

  if (target.harness === "agy") {
    console.log(
      JSON.stringify({
        injectSteps: [
          { systemMessage: { systemMessage: `${HEADER}\n\n${skill}` } },
          { systemMessage: { systemMessage: hc } },
          { systemMessage: { systemMessage: herdrApp } },
        ],
      }),
    );
    return;
  }

  if (target.harness === "codex" || target.harness === "gemini") {
    const combined = `${HEADER}\n\n${skill}\n\n---\n\n${hc}\n\n---\n\n${herdrApp}`;
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "SessionStart",
          additionalContext: combined,
        },
      }),
    );
    return;
  }

  const chunks = claudeChunks(skill, hc, herdrApp);
  if (target.index > chunks.length) return;
  let chunk = chunks[target.index - 1]!;
  if (chunks.length > target.slots && target.index === target.slots) {
    const notice =
      `\n\n[herdr-agent-context: truncated — needed ${chunks.length} Claude hook slots, configured ${target.slots}; ` +
      `run \`hc --skill\` / \`herdr-app --skill\` for the rest and bump CLAUDE_SLOTS in herdr-agent-hooks.ts]`;
    process.stderr.write(`herdr-agent-context: Claude hook output needed ${chunks.length} slots (have ${target.slots})\n`);
    const budget = CLAUDE_MAX_CHARS - notice.length;
    if (chunk.length > budget) chunk = chunk.slice(0, budget);
    chunk += notice;
  }
  process.stdout.write(`${chunk}\n`);
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`herdr-agent-context: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
