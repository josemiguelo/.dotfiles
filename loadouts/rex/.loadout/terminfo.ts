// Rex's terminal type set up for this account (macOS): `rex terminfo setup`
// installs the xterm-rex entry in ~/.terminfo, writes an ssh guard in
// ~/.config/rex/ssh_config and includes it from ~/.ssh/config, so hosts without
// the entry are told xterm-256color.
//
// check: `rex terminfo status` is ready and the guard is current (a newer Rex
// server rewrites the guard, so an upgrade needs this again).
// install: runs the setup. Rex itself is a beta downloaded by hand: without it,
// install says so.
// rex is only on PATH inside its own terminals, so it's found by its place: the
// server the app installed, or the one in the app bundle (REX_APPLICATIONS moves
// /Applications, for the test).
import { existsSync } from "node:fs";
import { $ } from "loadout/script";
import { tell } from "#user";

const NAME = "rex-terminfo";
const APPS = process.env.REX_APPLICATIONS || "/Applications";

function rex() {
  return [
    `${process.env.HOME}/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex`,
    `${APPS}/Rex Beta.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex`,
    `${APPS}/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex`,
  ].find((path) => existsSync(path));
}

export async function check() {
  const bin = rex();
  if (!bin) return false;
  const status = await $`${bin} --autostart=false terminfo status --json`.quiet().nothrow();
  if (status.exitCode !== 0) return false;
  const report = JSON.parse(status.stdout.toString()) as { conclusion?: string; guard_file_state?: string };
  return report.guard_file_state === "current" && (report.conclusion?.startsWith("Ready") ?? false);
}

export async function install() {
  const bin = rex();
  if (!bin) {
    tell(`
==> Install Rex first: download the Mac app (https://www.superlogical.com/rex),
    move it to /Applications and open it once, then run this again.`);
    throw new Error(`${NAME}: Rex isn't installed`);
  }
  await $`${bin} --autostart=false terminfo setup`;
  if (!(await check())) throw new Error(`${NAME}: still not ready, see "rex terminfo status"`);
}
