// herdr-omarchy-theme (../herdr.loadout.ts): Herdr in the current Omarchy
// theme's colors, with a tab bar that stands apart from the tabs. The colors
// are this repo's ~/.config/omarchy/themed/herdr-app.json.tpl, which Omarchy
// renders in place of its own on every theme change; the theme-set hook beside
// it selects the result in Herdr. This renders it for the theme already set.
import { readFileSync, statSync } from "node:fs";
import { $, outputOf } from "loadout/script";

const HOME = process.env.HOME!;
const TEMPLATE = `${HOME}/.config/omarchy/themed/herdr-app.json.tpl`;
const RENDERED = `${HOME}/.local/state/omarchy/current/theme/herdr-app.json`;
const APP = process.env.HERDR_APP_HOME || `${HOME}/.config/herdr-app`;

const changed = (file: string) => statSync(file, { throwIfNoEntry: false })?.mtimeMs;

/** What keeps Herdr off the template's colors, undefined when nothing does. */
async function wrong() {
  const template = changed(TEMPLATE);
  if (template === undefined) throw new Error(`no ${TEMPLATE}: apply the dotfiles first`);
  if ((changed(RENDERED) ?? 0) < template) return "the current theme was made before the template last changed";
  if (readFileSync(RENDERED, "utf8") !== readFileSync(`${APP}/themes/omarchy.json`, "utf8")) return "Herdr has other colors than the current theme's";
  // The app's own record of the theme picked for its default layout, light and dark.
  const mode = await outputOf($`omarchy-theme-color mode`);
  const picked = JSON.parse(readFileSync(`${APP}/layouts/.state/main.json`, "utf8")).theme;
  if ((typeof picked === "string" ? picked : picked?.[mode]) !== "omarchy") return `Herdr's ${mode} theme isn't Omarchy`;
}

export async function check() {
  const reason = await wrong();
  if (reason) console.warn(`herdr-omarchy-theme: ${reason}`);
  return !reason;
}

export async function install() {
  await $`omarchy-theme-refresh`;
  // The hook did this too, but only logs a failure.
  await $`omarchy-theme-set-herdr-app --activate`;
}
