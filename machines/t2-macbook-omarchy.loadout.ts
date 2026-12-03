import { machine } from "loadout";
import { omarchyInstaller } from "#installers/omarchy";
import type { Data } from "./data.ts";
import { bareRepos, kait2enDev } from "#tool/repos/repos";
import { intentionalSync } from "#tool/intentional/intentional";
import { omarchyIsoTestDeps } from "#tool/omarchy-iso-test/omarchy-iso-test";
import { t2Macbook } from "#profile/t2-macbook";

// MacBookPro16,1 (T2) running Omarchy.
machine<Data>("t2-macbook-omarchy", {
  extends: [t2Macbook],
  install: [
    // Omarchy ISO testing, also on fake hardware (omarchy-iso-test --fake-pci).
    omarchyInstaller(omarchyIsoTestDeps),
  ],
  run: [
    // The name this machine has synced under since Intentional's sync began.
    intentionalSync({ device: "t2-macbook" }),
    // The KaiT2en -> Omarchy work: its repos, then the rest (docs/t2-macbook.md);
    // and loadout-hq, where the loadout sessions start (start-dotfiles-change).
    bareRepos({ repos: ["t2-arch-packages", "omarchy", "omarchy-iso", "loadout-hq"] }),
    kait2enDev,
  ],
});
