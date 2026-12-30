import { profile } from "loadout";
import { brewCaskInstaller, brewInstaller, brewTap, brewTapCask } from "#installers/brew";
import type { Data } from "#data";
import { setupGit } from "#tool/git/git";
import { claude, claudeSettings, skillsRepo } from "#tool/claude/claude";
import { codex, codexSettings } from "#tool/codex/codex";
import { agy, agySettings } from "#tool/antigravity/antigravity";
import { n1passwordCli } from "#tool/1password/1password";
import { androidSdk } from "#tool/android-sdk/android-sdk";
import { awscli } from "#tool/awscli/awscli";
import { azureCli } from "#tool/azure-cli/azure-cli";
import { coreutils } from "#tool/coreutils/coreutils";
import { gawk } from "#tool/gawk/gawk";
import { gh } from "#tool/gh/gh";
import { ghostscript } from "#tool/ghostscript/ghostscript";
import { gnuSed } from "#tool/gnu-sed/gnu-sed";
import { herdrApp, herdrCore, herdrCoreSkill, herdrKeys, herdrOmarchyLayout, herdrSettings } from "#tool/herdr/herdr";
import { setupBrew } from "#tool/homebrew/homebrew";
import { jiraCli } from "#tool/jira-cli/jira-cli";
import { jordanbairdIce } from "#tool/jordanbaird-ice/jordanbaird-ice";
import { jq } from "#tool/jq/jq";
import { lunar } from "#tool/lunar/lunar";
import { meetingbar } from "#tool/meetingbar/meetingbar";
import { obs } from "#tool/obs/obs";
import { qemu } from "#tool/qemu/qemu";
import { scrcpy } from "#tool/scrcpy/scrcpy";
import { superwhisper } from "#tool/superwhisper/superwhisper";
import { terraform } from "#tool/terraform/terraform";
import { trashCli } from "#tool/trash-cli/trash-cli";
import { tree } from "#tool/tree/tree";
import { tryProgram } from "#tool/try/try";
import { unixodbc } from "#tool/unixodbc/unixodbc";
import { wget } from "#tool/wget/wget";
import { yq } from "#tool/yq/yq";
import { dotfilesAll } from "#tool/chezmoi/chezmoi";
import { kitty } from "#tool/kitty/kitty";
import { javaMacosIntegration, mise, miseDefaultPackages, miseTools, miseToolsLater } from "#tool/mise/mise";
import { masonKotlinLsp, nvimPlugins } from "#tool/nvim/nvim";
import { ngrok } from "#tool/ngrok/ngrok";
import { raycast } from "#tool/raycast/raycast";
import { tmux, tmuxPlugins, tpack } from "#tool/tmux/tmux";
import { rexTerminfo } from "#tool/rex/rex";
import { workmux, workmuxAgentsCleanup, workmuxLink } from "#tool/workmux/workmux";
import { downloadFonts } from "#tool/fonts/fonts";
import { everydayCli, herdrCommonSettings, shellScripts } from "./shared.loadout.ts";

// Every macOS machine. macOS ships zsh as the login shell, so zsh is neither
// installed nor switched to.
export const macos = profile<Data>("macos", {
  keepUnused: "the work laptop extends it, from a private child repo of this one",
  install: [
    setupBrew("macos"),
    ngrok,
    claude,
    agy("official-script"),
    herdrCore,
    brewInstaller(
      everydayCli,
      scrcpy,
      mise,
      tmux,
      awscli,
      trashCli,
      yq,
      azureCli,
      coreutils,
      gawk,
      gh,
      ghostscript,
      gnuSed,
      jiraCli,
      jq,
      qemu,
      tree,
      unixodbc,
      wget,
      tryProgram,
    ),
    brewTap(workmux, terraform),
    brewCaskInstaller(kitty, n1passwordCli, raycast, codex, jordanbairdIce, lunar, meetingbar, obs, superwhisper, herdrApp),
    brewTapCask(tpack),
  ],
  run: [
    dotfilesAll,
    setupGit,
    skillsRepo,
    herdrCoreSkill,
    claudeSettings,
    codexSettings,
    agySettings,
    herdrKeys({ global: { "ctrl-cmd-a": "mod.open:attach", "ctrl-cmd-p": "mod.open:commands" } }),
    herdrOmarchyLayout,
    herdrSettings({ ...herdrCommonSettings, updates: "off" }),
    workmuxLink,
    workmuxAgentsCleanup,
    nvimPlugins,
    masonKotlinLsp,
    downloadFonts,
    shellScripts,
    // Java's default too: java-macos-integration (core: it asks for sudo)
    // registers the JDKs there are, and the older ones come later, registered
    // the next time it runs.
    miseTools({ tools: ["node", "python", "neovim", "go", "java"] }),
    miseToolsLater,
    miseDefaultPackages,
    javaMacosIntegration,
    androidSdk,
    tmuxPlugins,
    rexTerminfo,
  ],
});
