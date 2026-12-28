#!/usr/bin/env bash
# Tests loadouts/hypr/.loadout/omarchy-hypr-config.ts's check, and the leaves
# hypr-option.lua lists for it, against a throwaway $HOME whose hyprland.lua
# loads Omarchy's bootstrap and helpers (the real ones: o.window comes from
# them) and then ~/.config/hypr/looknfeel.lua, a copy of this repo's
# hypr-config/looknfeel.lua with or without a piece. Omarchy's defaults stay
# out, so only that file's settings count. Then Super+C, V and X
# from hypr-config/bindings.lua, pressed in Herdr, a terminal and another app.
# Needs Omarchy; elsewhere it skips.
# Run: tests/test-omarchy-hypr-config.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HYPR="$REPO/loadouts/hypr/.loadout"
MODULE="$HYPR/omarchy-hypr-config.ts"
SRC="$HYPR/hypr-config/looknfeel.lua"
OMARCHY="${OMARCHY_PATH:-/usr/share/omarchy}"
if [[ ! -f "$OMARCHY/default/hypr/bootstrap.lua" ]] || ! command -v lua >/dev/null; then
  echo "skipped: needs Omarchy ($OMARCHY) and lua"
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO" LOADOUT_MACHINE=box MISE_DATA_DIR="$WORK/mise"
CONF="$HOME/.config/hypr"
mkdir -p "$CONF"
cat > "$CONF/hyprland.lua" <<'F'
dofile((os.getenv("OMARCHY_PATH") or "/usr/share/omarchy") .. "/default/hypr/bootstrap.lua")
require("default.hypr.helpers")
require("hypr.looknfeel")
F

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
contains() { [[ "$1" == *"$2"* ]] && ok "$3" || bad "$3 (expected to contain [$2], got [$1])"; }
lacks() { [[ "$1" != *"$2"* ]] && ok "$3" || bad "$3 (expected not to contain [$2], got [$1])"; }

RULE='o.window("dev\\.shuv\\.rex-rune", { tag = "+terminal" })'
LEAF="$(printf 'rule:class=dev\\.shuv\\.rex-rune\ttag=+terminal')"
leaves() { lua "$HYPR/lib/hypr-option.lua" leaves "$@"; }
check() { (cd "$REPO" && loadout bun tests/run-module.ts "$MODULE" check '{"files":["looknfeel"]}') > "$WORK/out" 2>&1; }
# The personal looknfeel.lua: this repo's, piped through a filter.
personal() { "$@" < "$SRC" > "$CONF/looknfeel.lua"; }

grep -qxF "$RULE" "$SRC" || { echo "hypr-config/looknfeel.lua has no rex-rune rule: update this test"; exit 1; }

echo "the leaves of a window rule"
contains "$(leaves "$SRC")" "$LEAF" "the repo file alone: the rule's match and property"
printf 'hl.window_rule({ match = { tag = "x", class = "^a$" }, opacity = { 0.9, 0.8 }, float = true })\n' > "$WORK/two.lua"
eq "$(leaves "$WORK/two.lua" | grep '^rule:')" "$(printf 'rule:class=^a$,tag=x\tfloat=true\nrule:class=^a$,tag=x\topacity=0.9 0.8')" \
  "each property a line of its own, the match's keys sorted, a list joined by spaces"
personal cat
contains "$(leaves)" "$LEAF" "the whole config: the same line"

echo "check"
personal cat
check; eq "$?" "0" "the file as it is: in effect"
personal grep -vxF "$RULE"
lacks "$(leaves)" "rule:" "without the rule: no rule in the config"
check; eq "$?" "1" "without the rule: missing (settings, binds and animations alone used to pass)"
personal sed 's/tag = "+terminal"/tag = "+other"/'
check; eq "$?" "1" "the rule with another tag: missing"

echo "Super+C, V and X"
cat > "$WORK/press.lua" <<'F'
-- press.lua <bindings.lua> <window class> <window tag>: what each key sends, with Omarchy's clipboard keys bound first.
local file, class, tag = arg[1], arg[2], arg[3]
local held, sent = {}, {}
local sink
sink = setmetatable({}, { __index = function(_, k) if type(k) == "number" then return nil end return sink end, __call = function() return sink end })
hl = setmetatable({
  bind = function(keys, run) held[keys] = held[keys] or {}; table.insert(held[keys], run) end,
  unbind = function(keys) held[keys] = nil end,
  get_active_window = function() return { class = class, tags = { tag } } end,
  dispatch = function(what) table.insert(sent, what.mods .. "+" .. what.key) end,
  timer = function() end,
  dsp = setmetatable({ send_key_state = function(k) return k end }, { __index = function() return sink end }),
}, { __index = function() return sink end })
dofile((os.getenv("OMARCHY_PATH") or "/usr/share/omarchy") .. "/default/hypr/bootstrap.lua")
require("default.hypr.helpers")
require("default.hypr.bindings.clipboard")
local bind = o.bind
dofile(file)
assert(o.bind == bind, "o.bind isn't put back")
for _, key in ipairs({ "C", "V", "X", "A" }) do
  sent = {}
  for _, run in ipairs(held["SUPER + " .. key]) do run() end
  io.write(key, "=", table.concat(sent, ","), " ")
end
F
press() { lua "$WORK/press.lua" "$HYPR/hypr-config/bindings.lua" "$@" 2>&1; }
eq "$(press herdr-app x)" "C= V= X= A=CTRL+A " "in Herdr: nothing, and Super+A as before"
eq "$(press kitty 'terminal*')" "C=CTRL SHIFT+C V=CTRL SHIFT+V X=CTRL+X A=CTRL+A " "in a terminal: Omarchy's, once each"
eq "$(press brave-browser x)" "C=CTRL+C V=CTRL+V X=CTRL+X A=CTRL+A " "in another app: Omarchy's, once each"
contains "$(leaves "$HYPR/hypr-config/bindings.lua")" "$(printf 'bind:SUPER+C\t<function Universal copy (not in Herdr)>')" "the leaves tell the key from Omarchy's own"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
