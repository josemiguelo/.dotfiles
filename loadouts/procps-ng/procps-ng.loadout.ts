// procps-ng: ps, free and friends; Homebrew's Linux install needs it.
import { omarchyInstaller, program } from "loadout";

export const procpsNg = program("procps-ng", { installWith: [omarchyInstaller] });
