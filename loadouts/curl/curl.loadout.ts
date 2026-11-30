// curl: downloads in install commands, and Homebrew's Linux install needs it.
import { program } from "loadout";
import { omarchyInstaller } from "#installers/omarchy";

export const curl = program("curl", { installWith: [omarchyInstaller] });
