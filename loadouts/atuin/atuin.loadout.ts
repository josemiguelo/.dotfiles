// atuin: shell history. Its zsh side is zsh's .zshrc and theme.zsh here, its
// settings ~/.atuin/config.toml.
import { program, script } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";
import { onepasswordSignin } from "#tool/1password/1password";

export const atuin = program("atuin", { installWith: [brewInstaller, omarchyInstaller] });

// Its sync account: on a new machine it asks for the login and waits, like
// onepassword-signin, and after it, so the credentials can be copied from the app.
export const atuinLogin = script("atuin-login", {
  description: "atuin logged in to its sync account",
  module: () => import("./.loadout/login.ts"),
  runAfter: [atuin, onepasswordSignin],
});
