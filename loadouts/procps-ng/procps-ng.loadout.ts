// procps-ng: ps, free and friends; Homebrew's Linux install needs it.
import { program } from "loadout";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const procpsNg = program("procps-ng", { installWith: [omarchyInstaller] });
