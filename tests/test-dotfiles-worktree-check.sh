#!/usr/bin/env bash
# Tests loadouts/chezmoi/home/private_dot_local/bin/executable_dotfiles-worktree-check against a
# throwaway fixture: a fake $HOME, a tiny git repo as the main chezmoi source
# and a linked worktree of it, all inside one mktemp dir. HOME and the XDG
# dirs point there, so the real chezmoi binary only ever sees fixture
# config, state and files; the real home and dotfiles are never touched.
# Run: tests/test-dotfiles-worktree-check.sh
set -u

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/loadouts/chezmoi/home/private_dot_local/bin/executable_dotfiles-worktree-check"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/dotfiles-worktree-check-test.XXXXXX")"

# Deletes only the dir this run created.
cleanup() {
  case "${WORK:?}" in
    "${TMPDIR:-/tmp}"/dotfiles-worktree-check-test.*) rm -rf -- "${WORK:?}" ;;
    *) echo "refusing to delete $WORK" >&2 ;;
  esac
}
trap cleanup EXIT

export HOME="$WORK/home"
export XDG_CONFIG_HOME="$HOME/.config" XDG_CACHE_HOME="$HOME/.cache" XDG_DATA_HOME="$HOME/.local/share"
export GIT_CONFIG_GLOBAL="$WORK/gitconfig" GIT_CONFIG_NOSYSTEM=1
[[ "$HOME" == "$WORK"/* ]] || { echo "HOME is not inside the fixture" >&2; exit 1; }

SRC="$WORK/src"
WT="$WORK/wt"
mkdir -p "$HOME" "$XDG_CONFIG_HOME/chezmoi" "$SRC"
# Resolves symlinks (macOS's /tmp and /var are symlinks into /private) so
# $HOME matches the real path chezmoi and the script under test (pwd -P) use.
HOME="$(cd "$HOME" && pwd -P)"
export HOME
: > "$GIT_CONFIG_GLOBAL"
printf 'sourceDir = "%s"\n' "$SRC" > "$XDG_CONFIG_HOME/chezmoi/chezmoi.toml"

# The script asks chezmoi through `loadout --repo <checkout> chezmoi`; the
# fixture is a plain chezmoi source, so a fake loadout hands that to the real
# chezmoi as --source <checkout>.
mkdir -p "$WORK/bin"
printf '%s\n' '#!/usr/bin/env bash' \
  '[[ $1 == --repo && $3 == chezmoi ]] || { echo "fake loadout: unexpected $*" >&2; exit 99; }' \
  'src=$2; shift 3; exec chezmoi --source "$src" "$@"' > "$WORK/bin/loadout"
chmod +x "$WORK/bin/loadout"
export PATH="$WORK/bin:$PATH"

g() { git -c user.name=test -c user.email=test@example.com "$@"; }
g -C "$SRC" init -q -b master
echo a > "$SRC/dot_a"
g -C "$SRC" add -A
g -C "$SRC" commit -qm init
g -C "$SRC" worktree add -q -b feat "$WT"
chezmoi apply

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
contains() { [[ "$1" == *"$2"* ]] && ok "$3" || bad "$3 (expected to contain [$2], got [$1])"; }
not_contains() { [[ "$1" != *"$2"* ]] && ok "$3" || bad "$3 (expected NOT to contain [$2], got [$1])"; }

run() { out=$(sh "$SCRIPT" "$@" 2>&1); code=$?; }

echo "worktree that adds nothing"
run "$WT" "$SRC"
eq "$code" 0 "exits 0"
not_contains "$out" "left in" "lists nothing"

echo "worktree with a new file applied to \$HOME, another not applied"
echo new > "$WT/dot_new"
echo never > "$WT/dot_unapplied"
chezmoi --source "$WT" apply "$HOME/.new"
run "$WT" "$SRC"
eq "$code" 1 "exits 1, which stops workmux remove"
contains "$out" "$HOME/.new" "lists the applied file"
not_contains "$out" "$HOME/.unapplied" "skips a target that doesn't exist on disk"
not_contains "$out" "$HOME/.a" "skips a target the main source manages too"

echo "DOTFILES_CHECK_SKIP=1"
out=$(DOTFILES_CHECK_SKIP=1 sh "$SCRIPT" "$WT" "$SRC" 2>&1); code=$?
eq "$code" 0 "exits 0"
contains "$out" "$HOME/.new" "still lists the file"
contains "$out" "going ahead" "says it's leaving them"

echo "worktree that changed a managed file"
echo changed > "$WT/dot_a"
chezmoi --source "$WT" apply "$HOME/.a"
run "$WT" "$SRC"
contains "$out" "differ from" "says managed targets differ from the main source"
contains "$out" ".a" "names the changed target"

echo "the main source given as the worktree"
run "$SRC" "$SRC"
eq "$code" 2 "exits 2"
contains "$out" "is the main source" "says why"

echo "no arguments: the current checkout, against the main one"
out=$(cd "$SRC" && env -u WM_WORKTREE_PATH -u WM_PROJECT_ROOT sh "$SCRIPT" 2>&1); code=$?
eq "$code" 2 "in the main checkout: exits 2"
contains "$out" "is the main source" "in the main checkout: says why"
out=$(cd "$WT" && env -u WM_WORKTREE_PATH -u WM_PROJECT_ROOT sh "$SCRIPT" 2>&1); code=$?
contains "$out" "differ from $SRC" "in a worktree: compares it with the main checkout"

echo "as workmux's hook, in the bare-clone layout: WM_PROJECT_ROOT is the bare repo"
g init -q --bare "$WORK/bare.git"
out=$(cd "$WT" && WM_WORKTREE_PATH="$WT" WM_PROJECT_ROOT="$WORK/bare.git" sh "$SCRIPT" 2>&1); code=$?
contains "$out" "differ from $SRC" "compares the worktree with chezmoi's source, not the bare repo"
not_contains "$out" "bare.git" "never reads the bare repo"

echo "no arguments, with chezmoi's source in a .chezmoiroot folder (as the dotfiles' .chezmoi-home)"
mkdir -p "$SRC/home" && g -C "$SRC" mv dot_a home/dot_a && echo home > "$SRC/.chezmoiroot" || bad "the .chezmoiroot fixture"
out=$(cd "$SRC" && env -u WM_WORKTREE_PATH -u WM_PROJECT_ROOT sh "$SCRIPT" 2>&1); code=$?
eq "$code" 2 "in the main checkout: still exits 2"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
