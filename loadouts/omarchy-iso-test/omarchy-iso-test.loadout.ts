// Testing Omarchy ISOs (omacom/omarchy-iso's bin/omarchy-iso-test), including
// on hardware the VM doesn't have: `--fake-pci` (an Apple T2 is
// 106b:1802:088000) runs libvfio-user's gpio-pci-idio-16 sample as the fake
// device's vfio-user server. Arch doesn't package the library, so it's built
// from a clone (omarchy-iso's test/fake-pci.md):
//   meson setup build -Ddefault_library=static && ninja -C build samples/gpio-pci-idio-16
import { program } from "loadout";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

// One program per package, so each keeps its own version in state, diff and
// outdated; omarchyIsoTestDeps below keeps the machine to one line.

// The harness installs qemu-full itself on every run (omarchy-pkg-add, which
// needs a sudo prompt), so it's declared here rather than left to that.
export const qemuFull = program("qemu-full", {
  description: "QEMU with every component (what omarchy-iso-test asks for)",
  canWait: "VMs: a large install nothing in setup needs",
  installWith: [omarchyInstaller],
});

// libvfio-user's build deps.
export const meson = program("meson", { installWith: [omarchyInstaller] });

export const ninja = program("ninja", { installWith: [omarchyInstaller] });

export const jsonC = program("json-c", { installWith: [omarchyInstaller] });

export const cmocka = program("cmocka", { installWith: [omarchyInstaller] });

export const omarchyIsoTestDeps = [qemuFull, meson, ninja, jsonC, cmocka];
