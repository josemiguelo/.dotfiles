// herdr-omarchy-theme (../herdr.loadout.ts): Herdr in the current Omarchy
// theme's colors, light and dark. Omarchy writes them on every theme change;
// the theme-set hook (../home/private_dot_config/omarchy) selects them in Herdr
// each time. This does it for the theme already set.
import { readFileSync } from "node:fs";
import { $, outputOf } from "loadout/script";

const HOME = process.env.HOME!;
const RENDERED = `${HOME}/.local/state/omarchy/current/theme/herdr-app.json`;
const APP = process.env.HERDR_APP_HOME || `${HOME}/.config/herdr-app`;

const text = (file: string) => readFileSync(file, "utf8");

/** What keeps Herdr off the theme's colors, undefined when nothing does. */
async function wrong() {
  if (text(RENDERED) !== text(`${APP}/themes/omarchy.json`)) return "Herdr has other colors than the current theme's";
  // The app's own record: the layout it shows, and the themes picked for it.
  const layout = JSON.parse(text(`${APP}/shared.json`)).layout ?? "main";
  const mode = await outputOf($`omarchy-theme-color mode`);
  const picked = JSON.parse(text(`${APP}/layouts/.state/${layout}.json`)).theme;
  if ((typeof picked === "string" ? picked : picked?.[mode]) !== "omarchy") return `Herdr's ${mode} theme isn't Omarchy`;
}

export async function check() {
  const reason = await wrong();
  if (reason) console.warn(`herdr-omarchy-theme: ${reason}`);
  return !reason;
}

export async function install() {
  await $`omarchy-theme-set-herdr-app --activate`;
}
