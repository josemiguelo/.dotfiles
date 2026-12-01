-- find_tab: every tab (window) of every session, on this server and on the
-- hosts `rex hosts` lists, in one list; typing filters it by title ("agent"
-- leaves the agent tabs of all sessions) and choosing one jumps there. Each row
-- shows its session underneath, behind the host's name for a host's session.
--
--   rex do find_tab
--   init.lua binds it to keys.find_tab (keys.lua)

-- The most tabs read from one session when it can't be viewed.
local MAX_TABS = 64

-- A session's tabs: a list of { window_id, label }, and which one is showing
-- (nil when unknown). `session.view` only works for a session the caller is
-- attached to: that is the action's own, and in a script (`rex do`) the one it
-- is attached to; for any other it fails with 409 "stream is not attached".
-- The others' tabs come from `target.resolve`, which looks windows up by
-- position, and doesn't know which one is showing.
local function tabs_of(api, session_id)
  local view = api.session.view({ session_id = session_id })
  if view then
    return view.windows or {}, view.active_window_id
  end

  local positions = {}
  for i = 1, MAX_TABS do
    positions[i] = tostring(i)
  end
  local found, err = api.call("target.resolve", {
    kinds = { "window" },
    queries = positions,
    scope = { session = session_id },
  })
  if not found then
    return nil, nil, err
  end
  local windows = {}
  for _, result in ipairs(found.results or {}) do
    if result.status ~= "resolved" then
      break
    end
    windows[#windows + 1] = { window_id = result.target.window_id, label = result.target.label }
  end
  return windows
end

-- The tabs of one server's sessions, added to `items` (the rows) and `targets`
-- (where each row goes). `host` is nil for this server. A session that can't be
-- read is skipped with a warning. Nothing here asks the person anything, so it
-- can run in pcall.
local function add_tabs(host, ctx, items, targets)
  local api = host and rex.server(host) or rex
  local listing, err = api.call("session.list")
  if not listing then
    error(err or "session.list failed", 0)
  end
  for _, session in ipairs(listing.sessions or {}) do
    local windows, active_window_id, tabs_err = tabs_of(api, session.session_id)
    if not windows then
      rex.log("warn", "find_tab: skipped session " .. session.session_id .. ": " .. tostring(tabs_err))
    end
    for _, window in ipairs(windows or {}) do
      local current = host == nil and session.session_id == ctx.session_id and window.window_id == active_window_id
      local label = type(window.label) == "string" and window.label ~= "" and window.label or "(untitled)"
      local id = (host or "") .. "|" .. window.window_id
      items[#items + 1] = {
        id = id,
        title = label,
        subtitle = host and (host .. " · " .. (session.label or session.session_id)) or session.label,
        icon = host and "server" or "terminal",
        detail = current and "current" or nil,
      }
      targets[id] = { session_id = session.session_id, window_id = window.window_id }
    end
  end
end

rex.action({
  name = "find_tab",
  title = "Find Tab…",
  run = function(ctx)
    local items, targets = {}, {}

    -- This server's own tabs: failing here is an error.
    add_tabs(nil, ctx, items, targets)

    -- A host that can't be reached or listed is skipped, not an error: the
    -- other tabs still show.
    for _, host in ipairs(rex.servers()) do
      local ok, err = pcall(add_tabs, host, ctx, items, targets)
      if not ok then
        rex.log("warn", "find_tab: skipped host " .. host .. ": " .. tostring(err))
      end
    end

    local id, why, detail = rex.ui.pick({ title = "Find tab", placeholder = "Filter tabs by title", items = items })
    if id == nil then
      -- Closing the picker is not a failure; no app, no prompt support or a busy one is.
      if why ~= "cancelled" then
        rex.log("warn", "find_tab: no answer (" .. tostring(why) .. ")" .. (detail and (": " .. detail) or ""))
      end
      return
    end
    local target = targets[id]
    rex.client.queue("session.select", { session_id = target.session_id, window_id = target.window_id })
  end,
})
