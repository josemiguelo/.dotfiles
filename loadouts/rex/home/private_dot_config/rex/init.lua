-- Rex with its own keys, plus only what it lacks: ctrl+h/j/k/l across Neovim
-- and panes, a scratch terminal on one key, and the workmux dashboard in the
-- command palette; project.lua opens worktrees and directories, palette.lua adds
-- the command palette's commands, keys.lua has the keys that differ on Linux
-- (rex-rune). The server reads these files: after a change, run `rex config
-- reload`. A shortcut set in the app wins over them.

local terminal = "com.superlogical.terminal"
local shell = terminal .. ".shell"
local home = os.getenv("HOME")
local keys = require("keys")

-- The process in front in a block: its name and cwd. Empty when Rex can't say.
local function foreground(block_id)
  local process = rex.block.call(terminal, "process", { block_id = block_id })
  return type(process) == "table" and process.foreground or {}
end

local function active_window(session_id)
  local view, err = rex.session.view({ session_id = session_id })
  if not view then
    error(err, 0)
  end
  for _, window in ipairs(view.windows or {}) do
    if window.window_id == view.active_window_id then
      return window
    end
  end
end

-- ctrl+t: the tab's floating scratch terminal, as tmux-floating-scratchpad's,
-- one per tab here. Shows it, or hides it when it has the focus.
rex.action({
  name = "scratch",
  title = "Toggle the Scratch Terminal",
  run = function(ctx)
    local window = active_window(ctx.session_id)
    for _, layer in ipairs(window and window.layers or {}) do
      for _, block in ipairs(layer.kind == "floating" and layer.blocks or {}) do
        if block.label == "scratch" then
          local shown = layer.state ~= "minimized" and window.focused_block_id == block.block_id
          local _, err = rex.session.set_layer_state({
            session_id = ctx.session_id,
            layer_id = layer.layer_id,
            state = shown and "minimized" or "normal",
            focus = not shown,
          })
          if err then
            error(err, 0)
          end
          return
        end
      end
    end
    local node = rex.layout.block({ flavor = shell, options = { cwd = foreground(ctx.block_id).cwd or home } })
    node.block.label = "scratch"
    local _, err = rex.session.new_layer({
      session_id = ctx.session_id,
      bounds = { 0.05, 0.05, 0.9, 0.9 },
      focus = true,
      layout = node,
    })
    if err then
      error(err, 0)
    end
  end,
})
rex.bind("ctrl+t", "scratch")

-- The workmux dashboard over the whole tab; it closes when the dashboard does
-- (q, or jumping to an agent). No key: it's in the command palette.
rex.action({
  name = "workmux_dashboard",
  title = "Workmux Dashboard",
  run = function(ctx)
    local _, err = rex.session.new_layer({
      session_id = ctx.session_id,
      bounds = { 0, 0, 1, 1 },
      focus = true,
      layout = rex.layout.block({
        flavor = shell,
        options = {
          cwd = foreground(ctx.block_id).cwd or home,
          command = { home .. "/.local/bin/workmux-dashboard" },
        },
      }),
    })
    if err then
      error(err, 0)
    end
  end,
})

-- Toggle to the tab focused before this one, as tmux's last-window: the jump is
-- a focus change itself, so pressing it again comes back. Navigate Back would
-- need a Navigate Forward to undo it. Crosses sessions: the last tab may be in
-- another one.
rex.action({
  name = "tab_last",
  title = "Last Tab",
  run = function(ctx)
    local window = active_window(ctx.session_id)
    local result, err = rex.call("focus_history.reverse", {
      not_window_id = window and window.window_id,
    })
    if not result then
      error(err, 0)
    end
    -- The server's focus moved, but the Mac app doesn't follow a change made by
    -- an action (preview.36): have the app do the jump itself.
    if result.reversed then
      rex.client.queue("session.select", { session_id = result.session_id, window_id = result.window_id })
    end
  end,
})
rex.bind(keys.tab_last, "tab_last")

-- ctrl+h/j/k/l move between panes, as vim-tmux-navigator: Neovim and fzf get
-- the key instead, and Neovim moves on to the next pane from its edge
-- (nvim's features/tmux.lua). On Linux not k: rex-rune keeps ctrl+k.
local takes_the_key = { nvim = true, vim = true, view = true, nvimdiff = true, vimdiff = true, fzf = true }
for key, direction in pairs(keys.navigate) do
  rex.bind("ctrl+" .. key, function(ctx)
    if takes_the_key[foreground(ctx.block_id).name or ""] then
      return false
    end
    rex.session.focus_direction({ session_id = ctx.session_id, direction = direction, wrap = true })
    return true
  end)
end

require("project")
require("palette")
