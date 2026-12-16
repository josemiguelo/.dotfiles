import { program, script } from "loadout";
import { omarchyInstaller } from "#installers/omarchy";

export const flea = program("flea", { description: "Flea file manager", installWith: [omarchyInstaller] });

// Folio, Omarchy's file manager, stays installed: Omarchy's own scripts
// (theme backgrounds, RetroArch, the Dropbox panel) call it by name.
export const omarchyDefaultFiles = script("omarchy-default-files", {
  description: "Flea as omarchy's default file manager",
  module: () => import("./.loadout/default-files.ts"),
  rules: () => import("./.loadout/default-files.rules.ts"),
  runAfter: [flea],
});
