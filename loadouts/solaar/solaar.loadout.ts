import { program, script } from "loadout";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const solaar = program("solaar", { description: "Logitech device manager", installWith: [omarchyInstaller] });

// Launched when wanted, not at every login.
export const solaarNoAutostart = script("solaar-no-autostart", {
  description: "remove solaar autostart entry",
  runCommand: "sudo rm -f /etc/xdg/autostart/solaar.desktop",
  checkCommand: "test ! -f /etc/xdg/autostart/solaar.desktop",
  runAfter: [solaar],
});
