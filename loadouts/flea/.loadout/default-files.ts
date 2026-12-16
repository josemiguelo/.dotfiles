// Flea in Folio's place, through its own `flea --default`: the folder handler,
// "Show in folder" (a D-Bus service file in ~/.local/share that comes before
// Folio's), Omarchy's two file-manager keys and the Open and Save dialogs,
// which `flea --picker off` gives back to Folio. Flea writes the keys in a
// block of its own in Hyprland's bindings.lua, not hypr-config's, so that
// `flea --default off` undoes everything. Run that before removing the
// package: D-Bus doesn't fall back to Folio past the service file it leaves.
import { existsSync } from "node:fs";
import { $, outputOf, read } from "loadout/script";
import { HOME, liveInstance, noConfigErrors, probe } from "#hypr";
import type { Options } from "./default-files.rules.ts";

const ENTRY = "com.thisisgm.flea.desktop";
const PACKAGED = "/usr/share/dbus-1/services/com.thisisgm.flea.FileManager1.service";
const SERVICE = `${HOME}/.local/share/dbus-1/services/org.freedesktop.FileManager1.service`;
const PORTALS = `${HOME}/.config/xdg-desktop-portal/hyprland-portals.conf`;
const STATE = `${HOME}/.local/state/flea/ui.json`;
const KEYS = {
  "SUPER + SHIFT + F": "uwsm-app -- flea --gui",
  "SUPER + ALT + SHIFT + F": 'uwsm-app -- flea --gui "$(omarchy-cmd-terminal-cwd)"',
};

/** What follows key= in file, "" without it. */
const valueIn = async (file: string, key: string) =>
  (await read(file)).split("\n").find((line) => line.startsWith(`${key}=`))?.slice(key.length + 1) ?? "";

const chooser = () => valueIn(PORTALS, "org.freedesktop.impl.portal.FileChooser");

/** What isn't as asked. */
async function wrong({ dialogs }: Options) {
  const out: string[] = [];
  if ((await outputOf($`xdg-mime query default inode/directory`)) !== ENTRY) out.push("the folder handler");
  const exec = await valueIn(PACKAGED, "Exec");
  if (exec === "" || (await valueIn(SERVICE, "Exec")) !== exec) out.push("Show in folder");
  for (const [key, command] of Object.entries(KEYS)) if ((await probe(`bind:${key}`)) !== command) out.push(key);
  if ((await chooser()) !== (dialogs ? "flea;gtk" : "folio;gtk")) out.push("the file dialogs");
  return out;
}

export async function check(options: Options) {
  const left = await wrong(options);
  if (left.length > 0) console.warn(`not as asked: ${left.join(", ")}`);
  return left.length === 0;
}

export async function install(options: Options) {
  const sig = await liveInstance();
  // Flea picks the portal file by the desktop's name, which a shell over ssh lacks.
  const env = { ...process.env, XDG_CURRENT_DESKTOP: "Hyprland", ...(sig ? { HYPRLAND_INSTANCE_SIGNATURE: sig } : {}) };
  const before = await chooser();
  await $`flea --default`.env(env);
  if (!options.dialogs) await $`flea --picker off`.env(env);
  // Flea writes its state as it's used, so this is only where it starts.
  if (!existsSync(STATE)) await $`flea --ui-state ${JSON.stringify({ view: options.firstView })}`.env(env).quiet();

  const left = await wrong(options);
  if (left.length > 0) throw new Error(`not as asked after install: ${left.join(", ")}`);

  // Both read these files only when they start or are told to.
  await $`busctl --user call org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus ReloadConfig`.quiet();
  if ((await chooser()) !== before) await $`systemctl --user try-restart xdg-desktop-portal.service`;
  if (!sig) return console.log("Hyprland isn't reachable from here; the keys apply at the next login.");
  await noConfigErrors(sig);
}
