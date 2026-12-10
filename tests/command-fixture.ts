// What the commands' tests share: the real loadout, read from this $HOME
// before a test points HOME at a fixture (or the one DOTFILES_TEST_LOADOUT
// names, when set: another build, such as one not installed yet), and a
// command run as loadout's shim in ~/.local/bin runs it, with loadout's Bun.
import { chmodSync, realpathSync, writeFileSync } from "node:fs";

export const REPO = realpathSync(`${import.meta.dir}/..`);
export const LOADOUT = realpathSync(process.env.DOTFILES_TEST_LOADOUT || `${process.env.HOME}/.local/bin/loadout`);

/**
 * Whether LOADOUT runs `loadout bun <file>` in its own process: 1.2.0 and
 * later. Before it, the file runs in a child of loadout, which stays.
 */
export const IN_PROCESS = (() => {
  // Without bun test's BUN_BE_BUN, with which loadout would answer as bun.
  const env = { HOME: process.env.HOME ?? "", PATH: process.env.PATH ?? "" };
  const out = Bun.spawnSync([LOADOUT, "--version"], { env, stdout: "pipe", stderr: "ignore" }).stdout.toString();
  const m = out.match(/^loadout version (\d+)\.(\d+)\.\d+/);
  if (!m) throw new Error(`${LOADOUT} --version: no version in ${JSON.stringify(out)}`);
  return Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= 2);
})();

/** The source of the command name, which tool's .loadout/bin holds. */
export const source = (tool: string, name: string) => `${REPO}/loadouts/${tool}/.loadout/bin/${name}.ts`;

/** argv running the command's source as its shim does. */
export const command = (tool: string, name: string, ...args: string[]) => [LOADOUT, "bun", source(tool, name), ...args];

/** Puts the command in dir as a machine has it: an sh shim running the worktree's source with loadout's Bun. */
export function shim(dir: string, tool: string, name: string) {
  writeFileSync(`${dir}/${name}`, `#!/bin/sh\nexec '${LOADOUT}' bun '${source(tool, name)}' "$@"\n`);
  chmodSync(`${dir}/${name}`, 0o755);
}
