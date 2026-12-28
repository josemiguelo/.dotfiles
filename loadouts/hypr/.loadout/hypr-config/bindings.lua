-- Omarchy's Super+~ ("Move window to Quake console") is too easy to hit and
-- hides windows in special:qconsole. Super+` still shows and hides the console.
hl.unbind("SUPER + SHIFT + grave")

-- Omarchy's email and calendar keys open HEY (default/hypr/bindings/
-- applications.lua): Gmail and Google Calendar web apps in its place. Each key
-- is unbound first, as Omarchy's own comments say: two binds on one key would
-- both fire.
hl.unbind("SUPER + SHIFT + E")
o.bind("SUPER + SHIFT + E", "Gmail", { webapp = "https://mail.google.com/" })
hl.unbind("SUPER + SHIFT + ALT + E")
o.bind("SUPER + SHIFT + ALT + E", "New Gmail message", { webapp = "https://mail.google.com/mail/?view=cm&fs=1" })
hl.unbind("SUPER + SHIFT + C")
o.bind("SUPER + SHIFT + C", "Google Calendar", { webapp = "https://calendar.google.com/" })
-- Omarchy's keys for the herdr TUI (default/hypr/bindings/applications.lua and
-- utilities.lua) go: Herdr here is the desktop app, on Hyper+T.
hl.unbind("SUPER + CTRL + RETURN")
hl.unbind("SUPER + CTRL + K")

-- Omarchy's Super+C, V and X send Ctrl+C, V and X to a window it doesn't know
-- as a terminal. In Herdr those reach the running program (Ctrl+C interrupts
-- it), so there the three do nothing: Ctrl+Shift+C and V are Herdr's own.
-- Omarchy's file runs again for its own actions, every other bind in it skipped.
do
  local bind, clipboard = o.bind, assert(package.searchpath("default.hypr.bindings.clipboard", package.path))
  local ours = { ["SUPER + C"] = true, ["SUPER + V"] = true, ["SUPER + X"] = true }
  o.bind = function(keys, description, send)
    if not ours[keys] then return end
    hl.unbind(keys)
    bind(keys, description .. " (not in Herdr)", function()
      local window = hl.get_active_window()
      if window and window.class == "herdr-app" then return end
      send()
    end)
  end
  local ok, why = pcall(dofile, clipboard)
  o.bind = bind
  if not ok then error(why, 0) end
end
