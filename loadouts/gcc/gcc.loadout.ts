// gcc: the C compiler builds need (Homebrew's Linux install).
import { program } from "loadout";
import { omarchyInstaller } from "#installers/omarchy";

export const gcc = program("gcc", { installWith: [omarchyInstaller] });
