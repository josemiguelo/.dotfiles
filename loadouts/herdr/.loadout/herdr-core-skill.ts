// herdr-core-skill (../herdr.loadout.ts): the agent skill for herdr-core,
// herdr-core-skill.md beside this file. It stands in for the one in Herdr's
// repo, by the same name, which tells agents to prefer hc everywhere and to ask
// when they aren't in Herdr: this one says hc inside Herdr, the agent's own
// sub-agents in tmux, Rex and anywhere else. Both leave the manual to
// `hc --skill`, always the installed version's.
//
// One copy, in ~/.agents/skills (Codex, Gemini CLI and Antigravity read it),
// and a link to it in ~/.claude/skills (Claude Code reads only that one).
import { lstatSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const HOME = process.env.HOME!;
const SHARED = `${HOME}/.agents/skills/herdr-core`;
const CLAUDE = `${HOME}/.claude/skills/herdr-core`;
const SKILL = readFileSync(`${import.meta.dir}/herdr-core-skill.md`, "utf8");

const at = (path: string) => lstatSync(path, { throwIfNoEntry: false });

/** The shared folder's SKILL.md, undefined when there's none. */
function installed() {
  return at(`${SHARED}/SKILL.md`) ? readFileSync(`${SHARED}/SKILL.md`, "utf8") : undefined;
}

const linked = () => (at(CLAUDE)?.isSymbolicLink() ?? false) && readlinkSync(CLAUDE) === SHARED;

export async function check() {
  const text = installed();
  if (text === undefined) console.warn(`herdr-core-skill: not in ${SHARED}`);
  else if (text !== SKILL) console.warn(`herdr-core-skill: ${SHARED} has another version`);
  if (!linked()) console.warn(`herdr-core-skill: ${CLAUDE} isn't a link to it`);
  return text === SKILL && linked();
}

export async function install() {
  // Someone else's (a package's link, a copy made by hand): the user's to look at.
  if (at(SHARED)?.isSymbolicLink()) throw new Error(`${SHARED} is a link to ${readlinkSync(SHARED)}: move it away first`);
  if (at(CLAUDE) && !linked()) throw new Error(`${CLAUDE} exists and isn't a link to ${SHARED}: move it away first`);
  mkdirSync(SHARED, { recursive: true });
  writeFileSync(`${SHARED}/SKILL.md`, SKILL);
  if (linked()) return;
  mkdirSync(dirname(CLAUDE), { recursive: true });
  symlinkSync(SHARED, CLAUDE);
}
