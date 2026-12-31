# Feature worktrees

The repo is a bare clone in `~/Repos/gh/josemiguelo/dotfiles` (bootstrap.sh makes it); `master`'s worktree, `all_worktrees/master`, is the main checkout (`LOADOUT_REPO`, chezmoi's `sourceDir`), and features are bench worktrees beside it, `all_worktrees/<feature>`. `bench wt add <feature>` makes one from `master`'s last commit, so commit `master` first; `bench session open <feature>` shows it as a Herdr space, `dotfiles <feature>` (`docs/herdr.md`). In a loadout-hq session, `bench session add-repo dotfiles` makes it instead, named after the topic, and the session keeps track of it.

chezmoi always reads one source, `chezmoi source-path`: the main checkout's `.chezmoi-home/`, which loadout builds from `master`'s tool folders. Inside a worktree a plain `chezmoi apply` applies `master`, and a plain `chezmoi add` writes into that build, where the next loadout command overwrites it. So use `loadout --repo <worktree> chezmoi …` there: it brings the worktree's own build up to date first and keeps chezmoi's writes in the tool folders (`chezmoi --source <worktree>` reads that build as it is, maybe stale). A fresh worktree has no `.chezmoi-home/` until a loadout command runs in it (`loadout --repo <worktree> repo compile`): chezmoi and `chztry` need one first. The `chz*` commands (`loadouts/chezmoi/.loadout/bin/`, their work in `#chz`) do this for the read-only ones (`chzdi`, `chzapnv`) and refuse the others. In Neovim (`features/chezmoi.lua`), a file saved in a worktree isn't auto-applied, and `<leader>sz` lists that worktree's files.

A machine set up before this layout has a plain clone in `~/.local/share/chezmoi`: once that clone has pulled the commit that moved it, `loadout bun ~/.local/share/chezmoi/loadouts/chezmoi/.loadout/move-checkout.ts` moves it (it refuses while the clone has feature worktrees, unpushed commits or changes outside `machines/state/`) and says what to run next.

## Trying a feature

In this order of preference (`WT` is the worktree root):

1. `loadout --repo "$WT" chezmoi diff`.
2. `chztry <program> [args…]` from inside the worktree: it renders the worktree, minus scripts and externals, into `$XDG_RUNTIME_DIR/chztry/<feature>` and runs the program with `XDG_CONFIG_HOME`, `ZDOTDIR` and `STARSHIP_CONFIG` pointing there and the preview's `~/.local/bin` first on `PATH` (its commands' shims rewritten to run the worktree's copies) (`chztry nvim`, `zsh`, `kitty`, `yazi`). A program that reads its config from elsewhere needs its variable added to `chztry` (`tryIn` in `loadouts/chezmoi/.loadout/lib/chz.ts`), or rendering by hand: `chezmoi --source "$WT" --destination "$PREVIEW" --persistent-state "$PREVIEW.boltdb" apply --exclude scripts,externals`.
3. `loadout --repo "$WT" chezmoi apply <target>…` for only the targets being tested, for what only works in place (Hyprland, shell startup files).

Never apply a whole worktree: the next apply from `master` reverts its edits, and its new files stay in `$HOME` if the feature is abandoned.

## Finishing or abandoning

- To finish, commit in the worktree with removed paths in their tool's `home/.chezmoiremove`. `bench wt merge <feature>` rebases it onto `master` if `master` moved, then fast-forwards `master`. It leaves the main checkout's uncommitted files alone and refuses when the merge touches one (`machines/state/<machine>.json`, which loadout writes: `git stash` it for the merge and pop it after). From the main checkout, run `loadout chezmoi diff` and `loadout config apply` (which also applies the `/` configs), then push. Last, `bench session close <feature> --if-open` and `bench wt remove <feature> --delete-branch`, from outside the worktree and its space. A loadout-hq session's worktree goes with `bench session finish` (loadout-hq's `docs/worktrees.md`).
- To abandon the change, close its space (`bench session close <feature> --if-open`), then `bench wt remove <feature> --delete-branch --force-branch` drops the worktree and its unmerged commits (`--force` too for uncommitted changes). It first runs `dotfiles-worktree-check` (the `pre_remove` hook), which lists the files only the worktree manages that exist on disk and stops the removal. Delete what shouldn't stay, or set `DOTFILES_CHECK_SKIP=1` to keep them. `loadout config apply` from `master` restores the files the feature changed.

## Paths that outlive the worktree

- Templates never embed `.chezmoi.sourceDir` or a worktree path: the target would point into a deleted worktree.
- A loadout script that writes its own path into a file outside the repo (an Omarchy hook, a command wrapper: `herdr-omarchy-theme.ts`, `omarchy-scratchpad-opacity.ts`) takes it from `mainCheckoutPath` (`"loadout/script"`), which gives the main checkout's copy even from a worktree. So a hook installed while trying a feature runs `master`'s copy until the merge (run the worktree's copy by hand to try it). A script new to the feature has no copy on `master` yet, so it writes its worktree path; loadout's `check` on `master` sees the path differ after the merge and installs again.
