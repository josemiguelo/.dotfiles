// rex-pacman-hook: what Omarchy's pre-refresh-pacman hook
// (~/.config/omarchy/hooks/pre-refresh-pacman.d/rex) runs. `omarchy refresh
// pacman` and channel switches just rewrote /etc/pacman.conf from Omarchy's
// channel template, without the Includes of Rex's repos
// (loadouts/rex/.loadout/arch-repos.ts): put back each one whose file is
// there, unless pacman.conf already has it. The files in /etc/pacman.d stay
// as they were. REX_PACMAN_ROOT, for tests, is prefixed to every path under
// /etc.
import { existsSync, readFileSync } from "node:fs";

if (import.meta.main) {
  const root = process.env.REX_PACMAN_ROOT ?? "";
  const conf = `${root}/etc/pacman.conf`;
  for (const file of ["rex.conf", "rex-rune.conf"]) {
    if (!existsSync(`${root}/etc/pacman.d/${file}`)) continue;
    const line = `Include = /etc/pacman.d/${file}`;
    if (readFileSync(conf, "utf8").split("\n").includes(line)) continue;
    const tee = Bun.spawnSync(["sudo", "tee", "-a", conf], { env: process.env, stdin: new Blob([`${line}\n`]), stdout: "ignore", stderr: "inherit" });
    if (tee.exitCode !== 0) process.exit(tee.exitCode ?? 1);
  }
}
