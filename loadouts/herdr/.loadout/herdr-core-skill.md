---
name: herdr-core
description: "Inside Herdr only (`mux-which` prints herdr): run sub-agents, other agents, background tasks, servers and long commands with herdr-core's CLI, hc, instead of your own sub-agent tool, shell '&', nohup or tmux; read and control terminals; arrange the Herdr window. In tmux, Rex or any other terminal, use your own sub-agents and background commands, not hc. Also when the user asks for hc, herdr-core or the Herdr app by name, or to build Herdr mods and layouts."
---

First, which terminal you're in: run `mux-which`.

- **It prints `herdr`**: when you'd start a sub-agent, a background task, a
  server or a long command, do it with `hc`.
- **It prints anything else, or fails**: use your own sub-agents and
  background commands, as if this skill weren't here. Don't ask whether to use
  `hc`; use it only when the user asks for it by name.

This says what to run them with, not when: start a sub-agent only when you
otherwise would.

Before using `hc`, run `hc --skill` and follow it; where it says to prefer `hc`,
the rule above decides. For the Herdr window (spaces, tabs, splits, layouts,
mods), run `herdr-app --skill`. Neither is `herdr`, the older terminal
multiplexer, which has its own command and skill.

## Place a sub-agent in a split

Right after `hc run --bg`, Herdr's window may report `no running terminal`.
Wait briefly and retry placement with the same terminal ID.

`terminal.keep` splits the pane with window focus. It has no `--pane` or
`--tab` flag. If the terminal already occupies a pane, `terminal.keep` focuses
that pane and ignores `--place`.

1. If the terminal already has a pane elsewhere (for example, a tab opened
   from the peek overlay), run `herdr-app do terminal.park --terminal <id>`.
   This detaches the pane and keeps the process alive.
2. Focus the target pane with `herdr-app do pane.focus --pane <pane-id>`.
3. Run `herdr-app do terminal.keep --terminal <id> --place right` for a
   vertical split beside it, or use `--place down` for a split below it.
   Check that the JSON reply shows `pending: true` and the intended tab.
