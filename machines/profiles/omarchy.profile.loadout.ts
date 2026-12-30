import { profile } from "loadout";
import { flatpakInstaller } from "#installers/flatpak";
import { brewCaskInstaller, brewInstaller, brewTap } from "#installers/brew";
import { omarchyAurInstaller, omarchyInstaller } from "#installers/omarchy";
import type { Data } from "#data";
import { keychronLauncherAccess } from "#tool/keychron/keychron";
import { git, setupGit } from "#tool/git/git";
import { claudeSettings, skillsRepo } from "#tool/claude/claude";
import { codex, codexSettings } from "#tool/codex/codex";
import { agy, agySettings } from "#tool/antigravity/antigravity";
import { n1passwordCli, omarchy1password, onePassword, onepasswordSignin } from "#tool/1password/1password";
import { androidSdk } from "#tool/android-sdk/android-sdk";
import { anydesk } from "#tool/anydesk/anydesk";
import { awscli } from "#tool/awscli/awscli";
import { atuinLogin } from "#tool/atuin/atuin";
import { brave, omarchyBrave } from "#tool/brave/brave";
import { code, omarchyVscode } from "#tool/code/code";
import { curl } from "#tool/curl/curl";
import { gcc } from "#tool/gcc/gcc";
import { googleCloudCli } from "#tool/gcloud/gcloud";
import { ghostscript } from "#tool/ghostscript/ghostscript";
import { unlinkBrewGlib } from "#tool/homebrew/brew-glib";
import { setupBrew } from "#tool/homebrew/homebrew";
import { omarchyCloseWindowKey, omarchyHarpoon, omarchyHyprConfig, omarchyThemeMode } from "#tool/hypr/hyprland";
import { herdrAgentHooks, herdrApp, herdrCore, herdrCoreSkill, herdrKeys, herdrOmarchyLayout, herdrOmarchyTheme, herdrSettings } from "#tool/herdr/herdr";
import { intentional } from "#tool/intentional/intentional";
import { just } from "#tool/just/just";
import { libxcryptCompat } from "#tool/libxcrypt-compat/libxcrypt-compat";
import { obsidian } from "#tool/obsidian/obsidian";
import { omarchyAgentsPrune, omarchyDefaultBrowser, omarchyDefaultDictation } from "#tool/omarchy/omarchy-apps";
import { omarchyCommandOverrides, omarchyKeyboardBacklightGuard } from "#tool/omarchy/omarchy-overrides";
import { omarchyPackageLists } from "#tool/omarchy/omarchy-package-lists";
import { omarchyBarFn, omarchyIdle, omarchyLidSuspend, omarchyWorkspaceLayoutMenu } from "#tool/omarchy/omarchy-shell";
import { omarchyWebappClaude, omarchyWebappGmail, omarchyWebappGoogleCalendar, omarchyWebappsRemove } from "#tool/omarchy/omarchy-webapps";
import { procpsNg } from "#tool/procps-ng/procps-ng";
import { rtkit } from "#tool/rtkit/rtkit";
import { scrcpy } from "#tool/scrcpy/scrcpy";
import { slack } from "#tool/slack/slack";
import { spotify } from "#tool/spotify/spotify";
import { stremio } from "#tool/stremio/stremio";
import { sublimeText } from "#tool/sublime-text/sublime-text";
import { superwhisperSettings } from "#tool/superwhisper/superwhisper";
import { teamsForLinux } from "#tool/teams-for-linux/teams-for-linux";
import { trashCli } from "#tool/trash-cli/trash-cli";
import { vim } from "#tool/vim/vim";
import { vlc } from "#tool/vlc/vlc";
import { yq } from "#tool/yq/yq";
import { dotfilesAll } from "#tool/chezmoi/chezmoi";
import { kitty, omarchyDefaultTerminal, ttfFiracodeNerd } from "#tool/kitty/kitty";
import { mise, miseDefaultPackages, miseTools, miseToolsLater, omarchyDefaultAgent, openssl11 } from "#tool/mise/mise";
import { masonKotlinLsp, nvimPlugins } from "#tool/nvim/nvim";
import { ngrok } from "#tool/ngrok/ngrok";
import { omarchyTmuxTheme, removeBrewTmux, tmux, tmuxPlugins, tpack } from "#tool/tmux/tmux";
import { workmux, workmuxAgentsCleanup, workmuxLink } from "#tool/workmux/workmux";
import { rex, rexArchRepos, rexRune, rexServer } from "#tool/rex/rex";
import { defaultShell, zsh } from "#tool/zsh/zsh";
import { flathubRemote, flatpakProgram } from "#tool/flatpak/flatpak";
import { jetbrainsToolbox, linkJetbrainsLaunchersLinux } from "#tool/jetbrains/jetbrains";
import { everydayCli, herdrCommonSettings, shellScripts } from "./shared.loadout.ts";

// Every Omarchy machine: Omarchy's own installer for system packages, brew
// where Arch's package lags behind (trash-cli, awscli, vim) or is another
// tool under the same name (Arch's yq is kislyuk's, not mikefarah's).
export const omarchyProfile = profile<Data>("omarchy", {
  data: { omarchy: true },
  install: [
    omarchyInstaller(
      curl,
      git,
      gcc,
      procpsNg,
      zsh,
      mise,
      kitty,
      tmux,
      everydayCli,
      code,
      sublimeText,
      obsidian,
      spotify,
      vlc,
      onePassword,
      n1passwordCli,
      ttfFiracodeNerd,
      ghostscript,
      flatpakProgram,
      libxcryptCompat,
      rtkit,
    ),
    flatpakInstaller(flathubRemote, stremio),
    omarchyAurInstaller(slack, teamsForLinux, anydesk, brave, openssl11),
    omarchyPackageLists,
    setupBrew("linux"),
    jetbrainsToolbox("linux"),
    tpack("linux"),
    ngrok,
    intentional,
    agy("omarchy-command"),
    codex("omarchy-command"),
    herdrCore,
    herdrApp("omarchy-command"),
    brewInstaller(just, vim, scrcpy, awscli, trashCli, yq),
    brewTap(workmux),
    brewCaskInstaller(googleCloudCli),
    // Rex's server and rex-rune, from their own repos (docs/rex.md).
    rexArchRepos,
    rex,
    rexRune,
  ],
  run: [
    // claude comes from mise here (Omarchy's /etc/mise/conf.d/omarchy-tools.toml).
    dotfilesAll,
    setupGit,
    skillsRepo,
    herdrCoreSkill,
    herdrAgentHooks,
    claudeSettings,
    codexSettings,
    agySettings,
    herdrSettings(herdrCommonSettings),
    herdrOmarchyLayout,
    herdrOmarchyTheme,
    // Free in Herdr's Linux keys, Omarchy's keys.json and Hyprland's binds.
    herdrKeys({ global: { "ctrl-shift-a": "mod.open:attach", "ctrl-shift-m": "mod.open:commands" } }),
    workmuxLink,
    workmuxAgentsCleanup,
    defaultShell,
    nvimPlugins,
    masonKotlinLsp,
    unlinkBrewGlib,
    keychronLauncherAccess,
    shellScripts,
    // Each tool's default version now; the older ones and the rest later.
    miseTools({ tools: ["node", "python", "neovim", "go"] }),
    miseToolsLater,
    miseDefaultPackages,
    omarchyDefaultAgent({ agent: "claude" }),
    omarchyDefaultTerminal,
    tmuxPlugins,
    removeBrewTmux,
    rexServer,
    omarchyTmuxTheme,
    linkJetbrainsLaunchersLinux,
    androidSdk,
    // Hyprland
    omarchyHyprConfig({ files: ["input", "looknfeel", "bindings"] }),
    omarchyCloseWindowKey,
    omarchyHarpoon,
    omarchyThemeMode({ dark: "tokyo-night", light: "catppuccin-latte" }),
    omarchyBarFn(),
    omarchyWorkspaceLayoutMenu,
    // Apps the Omarchy way
    omarchy1password,
    onepasswordSignin,
    // Waits on a new machine for the atuin login. A machine shares its
    // history only if it lists this, so it's not in shared's lists.
    atuinLogin,
    omarchyVscode,
    omarchyBrave,
    omarchyDefaultBrowser({ browser: "brave" }),
    omarchyAgentsPrune({ keep: ["claude", "codex", "gh", "gemini", "agy"] }),
    // Web apps: Google's in HEY's place
    omarchyWebappsRemove({ names: ["Basecamp", "HEY"] }),
    omarchyWebappGmail,
    omarchyWebappGoogleCalendar,
    omarchyWebappClaude,
    omarchyCommandOverrides,
    omarchyKeyboardBacklightGuard,
    // The screensaver gets ~14 minutes (it starts at 150s) before the lock.
    omarchyIdle({ lockSeconds: 1000 }),
    omarchyLidSuspend,
    omarchyDefaultDictation,
    superwhisperSettings({ processing: "offline", general: { language: "auto" } }),
  ],
});
