// gcc: the C compiler builds need (Homebrew's Linux install).
import { omarchyInstaller, program } from "loadout";

export const gcc = program("gcc", { installWith: [omarchyInstaller] });
