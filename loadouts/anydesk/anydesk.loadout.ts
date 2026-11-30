// AnyDesk: from the AUR.
import { program } from "loadout";
import { omarchyAurInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const anydesk = program("anydesk", {
  description: "AnyDesk remote desktop",
  canWait: "a large app download; nothing in setup needs it",
  installWith: [
    // AnyDesk's own build; its unattended-access service is left disabled.
    omarchyAurInstaller({ packageName: "anydesk-bin" }),
  ],
});
