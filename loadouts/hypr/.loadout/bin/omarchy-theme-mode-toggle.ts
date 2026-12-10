// Switch Omarchy between the machine's dark and light theme: the light one
// when the current theme is dark, the dark one otherwise, or the one named
// (`dark` / `light`). The pair is ~/.config/omarchy/theme-mode.conf
// (dark=<theme>, light=<theme>), written by loadout's omarchy-theme-mode.
// Whether a theme is light is omarchy-theme-color's answer, the one
// omarchy-theme-set-gnome hands GTK and the portal (kitty follows that).
// Run by Hyper+Enter and the bar's theme-mode widget, by name: Omarchy's
// commands are on their PATH.
// usage: omarchy-theme-mode-toggle [dark|light]
import { readFileSync, existsSync } from "node:fs";

const CONF = `${process.env.HOME}/.config/omarchy/theme-mode.conf`;

function fail(message: string, code = 1): never {
  console.error(message);
  process.exit(code);
}

/** argv's output, trimmed; a failure ends this too. */
function outputOf(argv: string[]) {
  const p = Bun.spawnSync(argv, { env: process.env, stderr: "inherit" });
  if (!p.success) fail(`${argv.join(" ")} failed (exit ${p.exitCode})`);
  return p.stdout.toString().trim();
}

/** The last value conf gives key. */
const value = (conf: string, key: string) =>
  conf.split("\n").filter((l) => l.startsWith(`${key}=`)).map((l) => l.slice(key.length + 1)).at(-1) ?? "";

async function main(arg = "") {
  if (!existsSync(CONF)) fail(`no ${CONF}: loadout's omarchy-theme-mode writes it`);
  let want: string;
  if (arg === "dark" || arg === "light") want = arg;
  else if (arg === "") want = outputOf(["omarchy-theme-color", "mode"]) === "light" ? "dark" : "light";
  else fail("usage: omarchy-theme-mode-toggle [dark|light]", 2);

  const theme = value(readFileSync(CONF, "utf8"), want);
  if (!theme) fail(`${CONF} names no ${want} theme`);
  return Bun.spawn(["omarchy-theme-set", theme], { env: process.env, stdio: ["inherit", "inherit", "inherit"] }).exited;
}

if (import.meta.main) process.exit(await main(process.argv[2]));
