// fzf's palette for the scripts in ~/.local/bin, from the one place it's
// decided: ~/.config/fzf/theme.sh (loadouts/fzf), which zsh sources too.
// Its fzf-theme follows the terminal's light or dark theme as it is now.

import { join } from "node:path";

/** theme.sh's path: XDG_CONFIG_HOME's, else ~/.config's. */
export const themeFile = () => join(process.env.XDG_CONFIG_HOME || join(process.env.HOME ?? "", ".config"), "fzf", "theme.sh");

/**
 * The environment to run fzf with: env with FZF_DEFAULT_OPTS picked by
 * theme.sh now. Throws when theme.sh is missing or fails: fzf's dotfiles
 * come with every machine's core, so a missing one is a broken apply.
 */
export async function fzfEnv(env: Record<string, string | undefined> = process.env) {
  const file = themeFile();
  // bash, not sh: theme.sh is written for the shells that source it (zsh, bash).
  const proc = Bun.spawn(["bash", "-c", '. "$1" && printf %s "$FZF_DEFAULT_OPTS"', "bash", file], {
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [opts, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`${file} failed (exit ${code}): ${err.trim()}`);
  return { ...env, FZF_DEFAULT_OPTS: opts };
}
