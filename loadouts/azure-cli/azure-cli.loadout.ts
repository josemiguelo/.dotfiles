import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const azureCli = program("azure-cli", {
  description: "Azure CLI",
  canWait: "a large Homebrew install (its own Python); nothing in setup needs it",
  installWith: [brewInstaller],
});
