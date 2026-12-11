# The private child repo

The work laptop is declared by a private child repo of this one ([the loadout wiki, "A private child repo"](https://github.com/josemiguelo/loadout/wiki/Repo-Layout#a-private-child-repo)), which this repo knows nothing of. The child uses this repo's programs, scripts, profiles and `data` schema by name and adds its own machine, programs and dotfiles; loadout writes nothing into this repo from it but the editor's types (`node_modules/@types/loadout`, ignored).

- Keep this repo's names stable: a rename here breaks the child's compile (its `loadout machine sync` recompiles when this repo's manifests change).
- The public side keeps generic hooks the child's dotfiles plug into, no-ops without them: zsh's `conf.d` sources whatever lands there, Neovim imports `lua/overlay` when it exists, and `command-palette` reads `<registry>.local`. The loadout sessions start in loadout-hq, which names the child by name only; the child's own `AGENTS.md` lists the repos it adds.
- A file only the work machine had is removed by the child (its own `.chezmoiremove`), never named here.
- The one place this repo names the work laptop is its machine name, `work-mac`, in the T2 profile's `omarchySshd` keys: the T2 trusts GitHub keys by title, and `github-ssh-key` titles each machine's key with its name, so the T2's setup has to say it. It names no employer, client or hostname; nothing else of the laptop's comes here.
- The editor's types in this checkout on the work laptop: loadout writes its own on every command run on the child; bun's need `loadout bun install --frozen-lockfile` here once, as in a feature worktree.
- A data key the child needs is a generic one in this repo's `data` schema (like `work`).
- Git's identity is the same on every machine (`setup-git`): the name and GitHub's noreply address. What one machine needs on top, such as a work email for its work repos' folder, goes in `~/.gitconfig.local`, which `~/.gitconfig` includes last; the child ships its own.
