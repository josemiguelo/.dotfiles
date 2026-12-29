import { atuin } from "#tool/atuin/atuin";
import { bat } from "#tool/bat/bat";
import { eza } from "#tool/eza/eza";
import { fd } from "#tool/fd/fd";
import { gitDelta } from "#tool/git-delta/git-delta";
import { gum } from "#tool/gum/gum";
import { lazydocker } from "#tool/lazydocker/lazydocker";
import { lazygit } from "#tool/lazygit/lazygit";
import { ripgrep } from "#tool/ripgrep/ripgrep";
import { starship } from "#tool/starship/starship";
import { treeSitterCli } from "#tool/tree-sitter-cli/tree-sitter-cli";
import { zoxide } from "#tool/zoxide/zoxide";
import { btop } from "#tool/btop/btop";
import { fzf } from "#tool/fzf/fzf";
import { yazi } from "#tool/yazi/yazi";
import { setupCompletions, zshPlugins } from "#tool/zsh/zsh";

// What several profiles share. Plain lists, not templates: each profile
// still says which installer moves them. Adding a shell tool is one line
// here, not one per profile.
// The shell tools every Omarchy and macOS machine has.
export const everydayCli = [
  yazi,
  fzf,
  starship,
  atuin,
  bat,
  eza,
  btop,
  fd,
  gitDelta,
  gum,
  lazydocker,
  lazygit,
  ripgrep,
  treeSitterCli,
  zoxide,
];

export const shellScripts = [zshPlugins, setupCompletions];

// Herdr settings shared across Omarchy and macOS profiles. Platform-specific
// keys (such as updates: "off" on macOS for Homebrew cask installs) are added
// by each profile.
export const herdrCommonSettings = {
  telemetry: false,
  font: "FiraCode Nerd Font Mono",
  uiFont: "FiraCode Nerd Font",
  fontSize: 14,
  fontLigatures: true,
  zoom: 0.9,
  sounds: { enabled: true },
  terminalRtl: false,
  terminalLineHeight: 1,
  terminalCellWidth: 1,
  terminalScrollSpeed: 1,
  minimumContrast: 1,
  followDesktopWallpaper: false,
  layouts: {
    omarchy: {
      spacing: "compact",
      bars: "compact",
      text_padding: "compact",
      borders: "thick",
      corners: "square",
      pane_titles: "always",
      tab_bar: true,
      sidebar_footer: false,
      auto_pin_sessions: true,
    },
  },
};
