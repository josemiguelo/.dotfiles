// curl: downloads in install commands, and Homebrew's Linux install needs it.
import { program } from "loadout";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const curl = program("curl", { installWith: [omarchyInstaller] });
