// Slack: from the AUR.
import { program } from "loadout";
import { omarchyAurInstaller } from "#installers/omarchy";

export const slack = program("slack", {
  description: "Slack desktop app",
  canWait: "a large app download; nothing in setup needs it",
  installWith: [
    omarchyAurInstaller({ packageName: "slack-desktop" }),  // Slack's own build, repackaged
  ],
});
