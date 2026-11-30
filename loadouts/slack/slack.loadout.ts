// Slack: from the AUR.
import { program } from "loadout";
import { omarchyAurInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const slack = program("slack", {
  description: "Slack desktop app",
  canWait: "a large app download; nothing in setup needs it",
  installWith: [
    omarchyAurInstaller({ packageName: "slack-desktop" }),  // Slack's own build, repackaged
  ],
});
