# Completion for the chezmoi shortcuts in ~/.local/bin (chzdi, chzapnv, chzap,
# chzad, chzup, chztry: loadouts/chezmoi/.loadout/bin, #chz says what they
# do). zsh because completion is the shell's: they complete as chezmoi does,
# and chztry as a command that runs another.
(($+functions[compdef])) && compdef _chezmoi chzdi chzapnv chzap chzad chzup 2>/dev/null
(($+functions[compdef])) && compdef _precommand chztry 2>/dev/null
