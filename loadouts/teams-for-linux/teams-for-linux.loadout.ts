import { program } from "loadout";
import { omarchyAurInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const teamsForLinux = program("teams-for-linux", {
  description: "Microsoft Teams client",
  canWait: "a large app download; nothing in setup needs it",
  installWith: [
    omarchyAurInstaller({ packageName: "teams-for-linux-bin" }),  // the source package rebuilds Electron
  ],
});
