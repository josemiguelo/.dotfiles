-- The keys init.lua and project.lua add that differ between the Mac app and
-- rex-rune on Linux. On macOS they're on Command, which terminal programs don't
-- use. rex-rune reads cmd as Super, which Hyprland mostly keeps for itself
-- (Omarchy's Super+Ctrl+A is its Audio panel), and puts its own keys on
-- Ctrl+Shift, except Ctrl+K, its session switcher, which stays its own.

local uname = rex.exec({ "uname", "-s" }, { timeout = 5 })
local macos = uname ~= nil and uname.stdout:match("^Darwin") ~= nil

return {
  -- "Open Project…" (project.lua).
  open_project = macos and "ctrl+cmd+a" or "ctrl+shift+a",
  -- Back to the tab focused before this one (init.lua).
  tab_last = macos and "ctrl+cmd+l" or "ctrl+shift+l",
  -- ctrl+<key> moves to the pane in that direction (init.lua).
  navigate = macos and { h = "left", j = "down", k = "up", l = "right" } or { h = "left", j = "down", l = "right" },
}
