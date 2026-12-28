// herdr-active-tab (../herdr.loadout.ts): a border in the theme's accent around
// Herdr's active tab. Herdr has no setting for it and puts its own files back
// when they're edited, so this makes copies: the mod `marked-tabs`, its
// sheet-tabs with the border, and the layout `marked`, its main with that mod.
// Both are made from the installed files, so check says no after a Herdr update
// that changes them and install makes them again. When the code the border goes
// into has changed, both fail: fix EDITS.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { $ } from "loadout/script";

const APP = process.env.HERDR_APP_HOME || `${process.env.HOME}/.config/herdr-app`;
const MOD = "marked-tabs";
const LAYOUT = "marked";
const ASSETS = ["foot-left.svg", "foot-right.svg", "preview.svg", "sidebar.js"];

// The border runs just outside the tab, 1.5 wide, and ends in the two curves
// that join the tab to the pane below. A compact row has no curves.
const TAB = '        .text_color(ink)\n        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = c.id;';
const FEET = '        .when(c.active && !compact, el => el.child(foot("right").right(0)));\n';
const EDITS: [string, string][] = [
  [
    TAB,
    `        .when(c.active, el => el.relative().child(div().absolute().top(0).left(compact ? 0 : -1.5).right(compact ? 0 : -1.5).h(compact ? TAB_HEIGHT : TAB_HEIGHT - 9)
          .rounded_t(10).border_t(1.5).border_l(1.5).border_r(1.5).border_color(t.accent)))\n${TAB}`,
  ],
  [
    FEET,
    `${FEET.replace(";\n", "\n")}        .when(c.active && !compact, el => el.children(["left", "right"].map(side => {
          const line = svg(\`mods/${MOD}/line-\${side}.svg\`).size(9).absolute().bottom(0).text_color(t.accent);
          return side === "left" ? line.left(0) : line.right(0);
        })));\n`,
  ],
];
const line = (path: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9">\n  <path fill="none" stroke="currentColor" stroke-width="1.5" d="${path}"/>\n</svg>\n`;

/** The file's text, undefined when it isn't there. */
function read(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}

function shipped(path: string) {
  const text = read(`${APP}/${path}`);
  if (text === undefined) throw new Error(`no ${APP}/${path}: open Herdr once, it writes it`);
  return text;
}

/** text with `from`, which it must hold exactly once, replaced. */
function edit(text: string, from: string, to: string, file: string) {
  const found = text.split(from).length - 1;
  if (found !== 1) throw new Error(`${file} has this ${found} times, not once; Herdr changed it, so fix EDITS in herdr-active-tab.ts:\n${from}`);
  return text.replace(from, () => to);
}

/** Every file of the two copies, by its path in Herdr's folder. */
function wanted() {
  const files: Record<string, string> = {};
  for (const name of ASSETS) files[`mods/${MOD}/${name}`] = shipped(`mods/sheet-tabs/${name}`);
  let main = shipped("mods/sheet-tabs/main.js");
  for (const [from, to] of EDITS) main = edit(main, from, to, "mods/sheet-tabs/main.js");
  // Its own files, and the overlays it opens itself.
  files[`mods/${MOD}/main.js`] = main.replaceAll("mods/sheet-tabs/", `mods/${MOD}/`).replaceAll('mod: "sheet-tabs"', `mod: "${MOD}"`);
  files[`mods/${MOD}/mod.json`] = `${JSON.stringify({ ...JSON.parse(shipped("mods/sheet-tabs/mod.json")), title: "Marked tabs" }, null, 2)}\n`;
  files[`mods/${MOD}/line-left.svg`] = line("M0 8.25A8.25 8.25 0 0 0 8.25 0");
  files[`mods/${MOD}/line-right.svg`] = line("M.75 0A8.25 8.25 0 0 0 9 8.25");
  files[`layouts/${LAYOUT}.json`] = edit(shipped("layouts/main.json"), '"mod": "sheet-tabs"', `"mod": "${MOD}"`, "layouts/main.json");
  return files;
}

const stale = (files: Record<string, string>) => Object.keys(files).filter((path) => read(`${APP}/${path}`) !== files[path]);
/** The layout Herdr shows, by its own record. */
const shown = () => JSON.parse(read(`${APP}/shared.json`) ?? "{}").layout ?? "main";

export async function check() {
  const old = stale(wanted());
  for (const path of old) console.warn(`herdr-active-tab: ${path} isn't made from the installed Herdr's`);
  if (shown() !== LAYOUT) console.warn(`herdr-active-tab: Herdr shows the layout ${shown()}, not ${LAYOUT}`);
  return old.length === 0 && shown() === LAYOUT;
}

export async function install() {
  const files = wanted();
  // Herdr's own copy first: it brings main's saved sizes, options and theme.
  if (read(`${APP}/layouts/${LAYOUT}.json`) === undefined) await $`herdr-app do layout.clone --name main --as ${LAYOUT}`;
  mkdirSync(`${APP}/mods/${MOD}`, { recursive: true });
  // The layout is last, after the mod it names.
  for (const path of stale(files)) writeFileSync(`${APP}/${path}`, files[path]!);
  await $`herdr-app do layout.switch --name ${LAYOUT}`;
}
