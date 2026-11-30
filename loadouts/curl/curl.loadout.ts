// curl: downloads in install commands, and Homebrew's Linux install needs it.
import { omarchyInstaller, program } from "loadout";

export const curl = program("curl", { installWith: [omarchyInstaller] });
