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
