// libcrypt.so.1, which libxcrypt no longer ships (only .so.2): Kotlin/Native's
// linuxX64 binaries link it (Intentional's core tests and desktop daemon don't start without it).
import { program } from "loadout";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const libxcryptCompat = program("libxcrypt-compat", { installWith: [omarchyInstaller] });
