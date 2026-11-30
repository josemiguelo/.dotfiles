import { omarchyInstaller, program, script } from "loadout";

export const solaar = program("solaar", { description: "Logitech device manager", installWith: [omarchyInstaller] });

// Launched when wanted, not at every login.
export const solaarNoAutostart = script("solaar-no-autostart", {
  description: "remove solaar autostart entry",
  runCommand: "sudo rm -f /etc/xdg/autostart/solaar.desktop",
  checkCommand: "test ! -f /etc/xdg/autostart/solaar.desktop",
  runAfter: [solaar],
});
