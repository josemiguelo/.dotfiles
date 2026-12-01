#!/usr/bin/env bash
# Tests loadouts/rex/.loadout/arch-repos.ts with fakes on PATH and /etc and
# pacman's sync folder moved into a throwaway folder (REX_PACMAN_ETC,
# REX_PACMAN_SYNC): the fake pacman-conf lists the sections of the files
# pacman.conf includes, the fake pacman-key keeps the trusted fingerprints in
# $WORK/trusted, and the fake pacman "downloads" a list for each repo its
# --config includes. Nothing reaches the real pacman or its keyring.
# Run: tests/test-rex-arch-repos.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/rex/.loadout/arch-repos.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
mkdir -p "$WORK/bin"

REX_FPR=E28636AC71905C6DDE40C1EDFAA6B80F641307A7
RUNE_FPR=4BC4B85F4AF37FA0D834B0B52B192F3817340BAB

cat > "$WORK/bin/sudo" <<'F'
#!/usr/bin/env bash
exec "$@"
F
# The sections of the files <config> includes that exist, one per line.
cat > "$WORK/bin/sections-of" <<'F'
#!/usr/bin/env bash
sed -n 's/^Include = //p' "$1" | while read -r f; do [[ -f $f ]] && sed -n 's/^\[\(.*\)\]$/\1/p' "$f"; done
F
cat > "$WORK/bin/pacman-conf" <<'F'
#!/usr/bin/env bash
W="$(cd "$(dirname "$0")/.." && pwd)"
if [[ "${1:-}" == --repo-list ]]; then
  echo core; echo extra
  sections-of "$W/etc/pacman.conf"
else
  printf '[options]\nArchitecture = x86_64\nDBPath = /var/lib/pacman/\n[core]\nServer = https://core.example\n'
fi
F
cat > "$WORK/bin/pacman-key" <<'F'
#!/usr/bin/env bash
W="$(cd "$(dirname "$0")/.." && pwd)"
echo "pacman-key $*" >> "$W/log"
case "$1" in
--list-keys) grep -qxF "$2" "$W/trusted" 2>/dev/null && echo "uid           [  full  ] Someone" ;;
--add) [[ -f $2 ]] || { echo "no key $2" >&2; exit 1; } ;;
--lsign-key) echo "$2" >> "$W/trusted" ;;
esac
F
cat > "$WORK/bin/pacman" <<'F'
#!/usr/bin/env bash
W="$(cd "$(dirname "$0")/.." && pwd)"
echo "pacman $*" >> "$W/log"
[[ "$1 $2" == "-Sy --config" ]] || { echo "fake pacman: unexpected $*" >&2; exit 99; }
cp "$3" "$W/last-config"
sections-of "$3" | while read -r name; do : > "$W/sync/$name.db"; done
F
chmod +x "$WORK/bin/"*

export PATH="$WORK/bin:$PATH" REX_PACMAN_ETC="$WORK/etc" REX_PACMAN_SYNC="$WORK/sync"
export HOME="$WORK/home" LOADOUT_REPO="$REPO" LOADOUT_MACHINE=box MISE_DATA_DIR="$WORK/mise"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
contains() { [[ "$1" == *"$2"* ]] && ok "$3" || bad "$3 (expected to contain [$2], got [$1])"; }
lacks() { [[ "$1" != *"$2"* ]] && ok "$3" || bad "$3 (expected not to contain [$2], got [$1])"; }

# A machine as Omarchy leaves it: a pacman.conf without either repo.
reset() {
  rm -rf "$WORK/etc" "$WORK/sync" "$WORK/trusted" "$WORK/log" "$WORK/last-config"
  mkdir -p "$WORK/etc/pacman.d" "$WORK/sync" "$WORK/home"
  printf '[options]\nArchitecture = auto\n\n[core]\nInclude = /etc/pacman.d/mirrorlist\n' > "$WORK/etc/pacman.conf"
  : > "$WORK/log"
}
run() { (cd "$REPO" && loadout bun tests/run-module.ts "$MODULE" "$1") > "$WORK/out" 2>&1; }
log() { cat "$WORK/log"; }
includes() { grep -c "^Include = $WORK/etc/pacman.d/$1$" "$WORK/etc/pacman.conf"; }

echo "a machine without them"
reset
run check; eq "$?" "1" "check: not there"
run install; eq "$?" "0" "install succeeds"
contains "$(log)" "pacman-key --lsign-key $REX_FPR" "trusts Rex's key"
contains "$(log)" "pacman-key --lsign-key $RUNE_FPR" "trusts rex-rune's key"
contains "$(log)" "pacman-key --add $REPO/loadouts/rex/.loadout/rex.asc" "from the key file beside the script"
eq "$(cat "$WORK/etc/pacman.d/rex.conf")" '[rex]
SigLevel = Required DatabaseRequired
Server = https://pkgs.superlogical.com/rex/arch/preview/$arch' "rex.conf: the preview channel, signatures required, a literal \$arch"
contains "$(cat "$WORK/etc/pacman.d/rex-rune.conf")" "[rex-linux]" "rex-rune.conf: the [rex-linux] section"
eq "$(includes rex.conf) $(includes rex-rune.conf)" "1 1" "pacman.conf includes each once"
contains "$(cat "$WORK/last-config")" "Architecture = x86_64" "the refresh keeps pacman's options"
lacks "$(cat "$WORK/last-config")" "[core]" "and refreshes no other repo"
eq "$(ls "$WORK/sync" | LC_ALL=C sort | xargs)" "rex-linux.db rex.db" "both package lists downloaded"
run check; eq "$?" "0" "check: there"

echo "run again"
: > "$WORK/log"
run install; eq "$?" "0" "install succeeds"
lacks "$(log)" "pacman " "nothing refreshed"
lacks "$(log)" "--lsign-key" "no key signed again"
eq "$(includes rex.conf) $(includes rex-rune.conf)" "1 1" "no second Include"

echo "Rex already installed by its own script, on another channel"
reset
printf '[rex]\nSigLevel = Required DatabaseRequired\nServer = https://pkgs.superlogical.com/rex/arch/snapshot/$arch\n' > "$WORK/etc/pacman.d/rex.conf"
echo "Include = $WORK/etc/pacman.d/rex.conf" >> "$WORK/etc/pacman.conf"
echo "$REX_FPR" > "$WORK/trusted"
: > "$WORK/sync/rex.db"
run check; eq "$?" "1" "check: rex-rune's missing"
run install; eq "$?" "0" "install succeeds"
contains "$(cat "$WORK/etc/pacman.d/rex.conf")" "/snapshot/" "its channel is left as it is"
lacks "$(log)" "--lsign-key $REX_FPR" "its key isn't signed again"
eq "$(includes rex.conf) $(includes rex-rune.conf)" "1 1" "each included once"
run check; eq "$?" "0" "check: there"

echo "a repo file whose Include is gone (a pacman.conf rewrite without the hook)"
reset
printf '[rex]\nSigLevel = Required DatabaseRequired\nServer = https://pkgs.superlogical.com/rex/arch/snapshot/$arch\n' > "$WORK/etc/pacman.d/rex.conf"
run check; eq "$?" "1" "check: not configured"
run install; eq "$?" "0" "install succeeds"
contains "$(cat "$WORK/etc/pacman.d/rex.conf")" "/snapshot/" "the file's channel is kept"
eq "$(includes rex.conf) $(includes rex-rune.conf)" "1 1" "each included once"
run check; eq "$?" "0" "check: there"

echo "configured and trusted, but a package list missing"
rm "$WORK/sync/rex-linux.db"; : > "$WORK/log"
run check; eq "$?" "1" "check: not ready"
run install; eq "$?" "0" "install succeeds"
contains "$(log)" "pacman -Sy --config" "refreshes the lists"
[[ -f "$WORK/sync/rex-linux.db" ]] && ok "the list is there" || bad "the list is there"

echo "a refresh that downloads nothing"
reset
cat > "$WORK/bin/pacman" <<'F'
#!/usr/bin/env bash
exit 0
F
run install; eq "$?" "1" "install fails"
contains "$(cat "$WORK/out")" "no package list for [rex]" "and says which list"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
