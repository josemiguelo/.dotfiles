-- "Open Project…" (ctrl+cmd+a, kitty's key for tmux-attach; ctrl+shift+a in
-- rex-rune, keys.lua): a worktree of the focused pane's repo, or one of zoxide's
-- directories, as its own session. What already has a session is left out: the
-- session switcher (cmd+k, ctrl+k in rex-rune) goes to those.
-- ~/.local/bin/rex-open finds and opens them.

local terminal = "com.superlogical.terminal"
local home = os.getenv("HOME")
local rex_open = home .. "/.local/bin/rex-open"

local function pane_cwd(block_id)
  local process = rex.block.call(terminal, "process", { block_id = block_id })
  local foreground = type(process) == "table" and process.foreground
  return foreground and foreground.cwd or home
end

-- Whether a session is open for <label>. workmux may put a glyph before its
-- own "<project> <name>".
local function is_open(sessions, label)
  for _, session in ipairs(sessions) do
    local name = session.label or ""
    if name == label or name:sub(-(#label + 1)) == " " .. label then
      return true
    end
  end
  return false
end

local function candidates(cwd)
  local result, err = rex.exec({ rex_open, "list", cwd }, { timeout = 10 })
  if not result then
    error(err, 0)
  end
  local list, why = rex.call("session.list")
  if not list then
    error(why, 0)
  end
  local items, seen = {}, {}
  for line in result.stdout:gmatch("[^\n]+") do
    local kind, path, label, subtitle = line:match("^([^\t]*)\t([^\t]*)\t([^\t]*)\t([^\t]*)$")
    local id = kind and (kind .. ":" .. path)
    if id and not seen[id] and not is_open(list.sessions or {}, label) then
      seen[id] = true
      items[#items + 1] = {
        id = id,
        title = label,
        subtitle = subtitle,
        icon = kind == "worktree" and "branch" or "folder",
      }
    end
  end
  return items
end

rex.action({
  name = "open_project",
  title = "Open Project…",
  description = "A worktree or directory as its own session",
  -- An id from the list ("dir:<path>", "worktree:<path>") opens it unasked.
  args = { id = "string?" },
  run = function(ctx, args)
    local id = args.id
    if not id then
      id = rex.ui.pick({
        title = "Open project",
        placeholder = "Worktrees and directories",
        items = candidates(pane_cwd(ctx.block_id)),
      })
    end
    if not id then
      return
    end
    local kind, path = id:match("^(%a+):(.+)$")
    -- In a floating terminal: workmux needs one, and a failure shows there.
    local _, err = rex.session.new_layer({
      session_id = ctx.session_id,
      bounds = { 0.15, 0.25, 0.7, 0.5 },
      focus = true,
      layout = rex.layout.block({
        flavor = terminal .. ".shell",
        options = { cwd = home, command = { rex_open, kind, path } },
      }),
    })
    if err then
      error(err, 0)
    end
  end,
})
rex.bind(require("keys").open_project, "open_project")
