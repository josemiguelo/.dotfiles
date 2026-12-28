// codex-settings (../codex.loadout.ts): the keys of Codex's
// ~/.codex/config.toml that every machine sets, each written on its own.
// Codex writes to the same file (model, approval policy, trusted projects), so
// chezmoi doesn't own it: every other key and comment is left as it is.
//
// features.hooks = true: enables project .codex/hooks.json (loadout-hq and
// omarchy-t2-hq SessionStart hooks) and workmux's status-tracking hooks.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const SETTINGS = `${process.env.HOME}/.codex/config.toml`;

function readText(): string {
  try {
    return readFileSync(SETTINGS, "utf8");
  } catch (error: any) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
}

function parse(text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  const parsed = Bun.TOML.parse(text);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${SETTINGS} is not a TOML table`);
  }
  return parsed as Record<string, unknown>;
}

function hasHooks(parsed: Record<string, unknown>): boolean {
  const features = parsed.features;
  return typeof features === "object" && features !== null && !Array.isArray(features) && (features as Record<string, unknown>).hooks === true;
}

function withHooks(text: string): string {
  const parsed = parse(text);
  if (parsed.features !== undefined && (typeof parsed.features !== "object" || parsed.features === null || Array.isArray(parsed.features))) {
    throw new Error(`${SETTINGS}: features is not a TOML table`);
  }
  if (hasHooks(parsed)) return text;

  const lines = text.split("\n");
  // Handle a top-level dotted key (`features.hooks = false`) outside a table.
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*\[/.test(line)) inTable = true;
    if (!inTable && /^\s*features\.hooks\s*=/.test(line)) {
      lines[i] = "features.hooks = true";
      return lines.join("\n");
    }
  }

  const header = lines.findIndex((l) => /^\s*\[features\]\s*(?:#.*)?$/.test(l));
  if (header !== -1) {
    let end = lines.length;
    for (let i = header + 1; i < lines.length; i++) {
      if (/^\s*\[/.test(lines[i]!)) {
        end = i;
        break;
      }
    }
    for (let i = header + 1; i < end; i++) {
      if (/^\s*hooks\s*=/.test(lines[i]!)) {
        lines[i] = "hooks = true";
        return lines.join("\n");
      }
    }
    lines.splice(header + 1, 0, "hooks = true");
    return lines.join("\n");
  }

  if (!text.trim()) return "[features]\nhooks = true\n";
  const prefix = text.endsWith("\n\n") ? text : text.endsWith("\n") ? `${text}\n` : `${text}\n\n`;
  return `${prefix}[features]\nhooks = true\n`;
}

export async function check() {
  const ok = hasHooks(parse(readText()));
  if (!ok) console.warn("codex-settings: features.hooks isn't true");
  return ok;
}

export async function install() {
  const next = withHooks(readText());
  if (!hasHooks(parse(next))) throw new Error(`codex-settings: failed to set features.hooks in ${SETTINGS}`);
  mkdirSync(dirname(SETTINGS), { recursive: true });
  writeFileSync(SETTINGS, next);
}
