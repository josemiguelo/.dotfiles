// btop: the activity monitor, and what its GPU boxes need to read an AMD card.
import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const btop = program("btop", { installWith: [brewInstaller, omarchyInstaller] });

// ROCm SMI: btop loads it at runtime to read AMD GPUs; without it the amdgpu
// card has no box.
export const rocmSmiLib = program("rocm-smi-lib", { description: "ROCm SMI library (btop's AMD GPU stats)", installWith: [omarchyInstaller] });
