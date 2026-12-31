import { machine } from "loadout";
import { omarchyInstaller } from "#installers/omarchy";
import type { Data } from "./data.ts";
import { flea, omarchyDefaultFiles } from "#tool/flea/flea";
import { bareRepos, kait2enDev } from "#tool/repos/repos";
import { intentionalSync } from "#tool/intentional/intentional";
import { omarchyIsoTestDeps } from "#tool/omarchy-iso-test/omarchy-iso-test";
import { t2Macbook } from "#profile/t2-macbook";

// MacBookPro16,1 (T2) running Omarchy.
machine<Data>("t2-macbook-omarchy", {
  extends: [t2Macbook],
  data: { t2Sessions: true },
  install: [
    // Omarchy ISO testing, also on fake hardware (omarchy-iso-test --fake-pci).
    omarchyInstaller(omarchyIsoTestDeps),
    omarchyInstaller(flea),
  ],
  run: [
    // Pending: Flea for the Open and Save dialogs too. Folio keeps them while
    // Flea's drop the files Brave uploads through some sites' pickers
    // (github.com/thisisgm/flea/issues/445). Once that's fixed: dialogs: true, run
    // omarchy-default-files, then test a Brave upload and save, and screen sharing.
    omarchyDefaultFiles({ dialogs: false, firstView: "columns" }),
    // The name this machine has synced under since Intentional's sync began.
    intentionalSync({ device: "t2-macbook" }),
    // The KaiT2en -> Omarchy work: its repos, then the rest (docs/t2-macbook.md);
    // loadout-hq, where the loadout sessions start (sdc); and
    // omarchy-t2-hq, where the T2 ones do (stc, with data's t2Sessions).
    bareRepos({ repos: ["t2-arch-packages", "omarchy", "omarchy-iso", "loadout-hq", "omarchy-t2-hq"] }),
    kait2enDev,
  ],
});
