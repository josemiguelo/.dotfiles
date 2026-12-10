// The current directory as the shell that started this command names it, for
// the commands that resolve a path the user typed or open a session there.
import { realpathSync } from "node:fs";

/**
 * The current directory as the shell that started this names it: $PWD, when
 * it's still this directory (it keeps a symlinked path), else the real path.
 */
export function cwd() {
  const pwd = process.env.PWD;
  try {
    if (pwd && realpathSync(pwd) === process.cwd()) return pwd;
  } catch {
    // $PWD is gone.
  }
  return process.cwd();
}
