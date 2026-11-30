import { program, script } from "loadout";
import { omarchyAurInstaller } from "../omarchy/omarchy-installers.loadout.ts";

// The AUR's brave-bin (Brave's own build, repackaged), what Omarchy's
// `omarchy install browser brave` adds. The omarchy-brave script runs that
// installer for Omarchy's policy, flags and theme.
export const brave = program("brave", { description: "Brave browser", installWith: [omarchyAurInstaller({ packageName: "brave-bin" })] });

export const omarchyBrave = script("omarchy-brave", {
  description: "Brave, set up by Omarchy's browser installer",
  module: () => import("./.loadout/omarchy-brave.ts"),
  needsSudo: true,
  runAfter: [brave],
});
