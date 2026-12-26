// The running Brave, for scripts that add an extension to brave-flags.conf:
// Brave reads that file only when it starts.
import { readdirSync, readFileSync } from "node:fs";

const OPTION = "--load-extension=";

/**
 * The pids of the running Braves started without extension (its folder) on
 * their --load-extension; the last one counts, as in Chromium. Only main
 * processes: a child has a --type. Brave rewrites its command line in /proc as
 * one string, spaces between the arguments, so it's split on both. proc is
 * /proc, or a test's.
 */
export function bravesWithout(extension: string, proc = "/proc") {
  return readdirSync(proc).filter((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    let argv: string[];
    try {
      argv = readFileSync(`${proc}/${pid}/cmdline`, "utf8").split(/[\0 ]/);
    } catch {
      return false; // it ended meanwhile
    }
    if (!/(^|\/)brave$/.test(argv[0]) || argv.some((a) => a.startsWith("--type="))) return false;
    const loaded = argv.findLast((a) => a.startsWith(OPTION))?.slice(OPTION.length).split(",") ?? [];
    return !loaded.includes(extension);
  });
}
