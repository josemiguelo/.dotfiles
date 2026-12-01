-- find_tab: every tab (window) of every session, on this server and on the
-- hosts `rex hosts` lists, in one list; typing filters it by title ("agent"
-- leaves the agent tabs of all sessions) and choosing one jumps there. Each row
-- shows its session underneath, behind the host's name for a host's session.
--
--   rex do find_tab
--   init.lua binds it to keys.find_tab (keys.lua)
--
-- A script's calls can only see the session its stream is attached to
-- (`session.view` of another one fails with 409 "stream is not attached"), so
-- each session is attached to for its view, and the action's own is attached
-- again at the end.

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
    local attached, attach_err = api.session.attach({ session_id = session.session_id })
    local view = attached and attached.view
    if not view then
      rex.log("warn", "find_tab: skipped session " .. session.session_id .. ": " .. tostring(attach_err))
    end
    for _, window in ipairs(view and view.windows or {}) do
      local current = host == nil and session.session_id == ctx.session_id and window.window_id == view.active_window_id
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

    -- This server's own tabs: failing here is an error, after the action's own
    -- session is attached again.
    local home = ctx.session_id or rex.session_id
    local ok, err = pcall(add_tabs, nil, ctx, items, targets)
    rex.session.attach({ session_id = home })
    if not ok then
      error(err, 0)
    end

    -- A host that can't be reached or listed is skipped, not an error: the
    -- other tabs still show.
    for _, host in ipairs(rex.servers()) do
      local host_ok, host_err = pcall(add_tabs, host, ctx, items, targets)
      if not host_ok then
        rex.log("warn", "find_tab: skipped host " .. host .. ": " .. tostring(host_err))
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
