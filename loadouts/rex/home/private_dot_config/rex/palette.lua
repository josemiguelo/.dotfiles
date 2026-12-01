-- The command palette's registry (~/.config/command-palette/commands and
-- commands.local, the ones kitty's palette reads) as actions in Rex's own
-- palette. A command that takes arguments asks for them there (one question
-- each, titled, when the line's fifth field lists them); it then runs in
-- `zsh -ic`, in a floating terminal over the tab that stays up if it fails.
-- The registry is read when the config loads: after changing it, run
-- `rex config reload`.

local terminal = "com.superlogical.terminal"
local home = os.getenv("HOME")
local registry = (os.getenv("XDG_CONFIG_HOME") or (home .. "/.config")) .. "/command-palette/commands"

-- A line's tab-separated fields, empty ones kept.
local function fields(line)
  local list = {}
  for field in (line .. "\t"):gmatch("([^\t]*)\t") do
    list[#list + 1] = field
  end
  return list
end

local function run_in_terminal(ctx, command_line)
  local process = rex.block.call(terminal, "process", { block_id = ctx.block_id })
  local foreground = type(process) == "table" and process.foreground
  local script = command_line
    .. "\ncode=$?\nif (( code )); then print \"\\nexited $code; press a key to close\"; read -k1; fi\nexit $code"
  local _, err = rex.session.new_layer({
    session_id = ctx.session_id,
    bounds = { 0, 0, 1, 1 },
    focus = true,
    layout = rex.layout.block({
      flavor = terminal .. ".shell",
      options = { cwd = foreground and foreground.cwd or home, command = { "zsh", "-ic", script } },
    }),
  })
  if err then
    error(err, 0)
  end
end

-- A fifth field, "Worktree name|Branch name": each is asked on its own, in
-- Rex's input titled with it, and the answers go to the command as arguments in
-- that order. Escape on any of them cancels. nil when the field is empty.
local function questions(field)
  local list = {}
  for question in (field or ""):gmatch("[^|]+") do
    list[#list + 1] = question
  end
  return #list > 0 and list or nil
end

local function shell_quote(word)
  return "'" .. word:gsub("'", "'\\''") .. "'"
end

local function register(name, description, command_line, mode, asks)
  local slug = name:lower():gsub("[^a-z0-9]+", "_"):gsub("^_+", ""):gsub("_+$", "")
  rex.action({
    name = "cmd_" .. slug,
    title = name,
    description = description,
    category = "Commands",
    args = { args = "string?" },
    run = function(ctx, args)
      local typed = args.args
      if not typed and asks then
        local words = {}
        for _, question in ipairs(asks) do
          local answer = rex.ui.input({ title = question, placeholder = name })
          if not answer or answer == "" then
            return
          end
          words[#words + 1] = shell_quote(answer)
        end
        typed = table.concat(words, " ")
      elseif not typed and mode ~= "no-args" then
        typed = rex.ui.input({ title = name, placeholder = description })
        if not typed then
          return
        end
      end
      run_in_terminal(ctx, command_line .. " " .. (typed or ""))
    end,
  })
end

for _, path in ipairs({ registry, registry .. ".local" }) do
  local file = io.open(path)
  if file then
    for line in file:lines() do
      if not line:match("^%s*#") and not line:match("^%s*$") then
        local field = fields(line)
        local command_line = field[3] ~= nil and field[3] ~= "" and field[3] or field[1]
        register(field[1], field[2] or "", command_line, field[4], questions(field[5]))
      end
    end
    file:close()
  end
end
