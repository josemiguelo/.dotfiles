#!/usr/bin/env zsh
# Tests loadouts/zsh/home/private_dot_config/zsh/plugins/java/java.plugin.zsh in isolation: each
# case sources it in a fresh `zsh -c` subshell with $HOME (and PATH, to
# control whether `java` and `mise` are "installed") pointed at a throwaway
# fixture, so it never touches your real mise installs or cache. Run:
# tests/test-java-plugin.zsh
#
# Zsh-specific ($+commands[...], ${(q)...}, ${var:h}), so this must run
# under zsh, not bash.

SCRIPT_DIR="${0:A:h}/.."
SCRIPT="$SCRIPT_DIR/loadouts/zsh/home/private_dot_config/zsh/plugins/java/java.plugin.zsh"
WORK="$(mktemp -d)"

cleanup() { rm -rf -- "${WORK:?}" }
trap cleanup EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1" }
bad() { fail=$((fail + 1)); echo "  FAIL - $1" }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])" }

# A fake `java` (so $+commands[java] is true) and a fake `mise` whose
# `which catalina.sh` answers $FAKE_CATALINA_SH — set but empty means "mise
# knows no catalina.sh" — and counts its own invocations in $HOME/call-count,
# so tests can tell whether the cache was regenerated or reused. PATH="/bin"
# (no java) is used directly where a test needs java "not installed".
mkdir -p "$WORK/fakebin"
cat > "$WORK/fakebin/java" <<'EOF'
#!/bin/sh
echo fake-java
EOF
cat > "$WORK/fakebin/mise" <<'EOF'
#!/bin/sh
n=$(cat "$HOME/call-count" 2>/dev/null || echo 0)
echo $((n + 1)) > "$HOME/call-count"
[ "$#" = 4 ] && [ "$1" = -C ] && [ "$2" = "$HOME" ] &&
  [ "$3 $4" = "which catalina.sh" ] || exit 1
answer=${FAKE_CATALINA_SH-/fake/tomcat-9/bin/catalina.sh}
[ -n "$answer" ] || exit 1
echo "$answer"
EOF
chmod +x "$WORK/fakebin/java" "$WORK/fakebin/mise"
FAKE_PATH="$WORK/fakebin:/usr/bin:/bin"

# Runs the plugin in a fresh subshell with $1 as $HOME and $2 as PATH, then
# echoes "$JAVA_HOME|$CATALINA_HOME". JAVA_HOME comes in as $3 (what mise
# would have exported); CATALINA_HOME starts empty.
run_with_home() {
  local fixture_home="$1" fixture_path="$2" java_home="${3-}"
  HOME="$fixture_home" PATH="$fixture_path" SCRIPT="$SCRIPT" JAVA_HOME="$java_home" \
    CATALINA_HOME="" CATALINA_BASE="" XDG_CACHE_HOME="" XDG_DATA_HOME="" MISE_DATA_DIR="" \
    XDG_CONFIG_HOME="" MISE_CONFIG_DIR="" MISE_GLOBAL_CONFIG_FILE="" \
    XDG_STATE_HOME="${4-}" SHOW_BASE="${5-}" zsh -c '
    source "$SCRIPT"
    if [[ -n $SHOW_BASE ]]; then
      print -r -- "$CATALINA_HOME|$CATALINA_BASE"
    else
      print -r -- "$JAVA_HOME|$CATALINA_HOME"
    fi
  '
}

# A fixture where mise has tomcat installed.
with_tomcat() {
  mkdir -p "$1/.local/share/mise/installs/tomcat"
}

### java not installed ###
echo "java not on PATH"

fixture="$WORK/no-java"
with_tomcat "$fixture"
result=$(run_with_home "$fixture" "/bin")
eq "$result" "|" "does nothing at all (no JAVA_HOME, no CATALINA_HOME)"
[[ ! -e "$fixture/.cache" ]] && ok "creates no cache directory" || bad "creates no cache directory"

### JAVA_HOME is mise's business ###
echo "JAVA_HOME"

fixture="$WORK/java-home"
mkdir -p "$fixture"
result=$(run_with_home "$fixture" "$FAKE_PATH" "/from/mise/java-21")
eq "${result%%|*}" "/from/mise/java-21" "leaves the JAVA_HOME mise exported alone"
result=$(run_with_home "$fixture" "$FAKE_PATH")
eq "${result%%|*}" "" "never sets JAVA_HOME itself"

### no tomcat installed ###
echo "no tomcat installed"

fixture="$WORK/no-tomcat"
mkdir -p "$fixture"
result=$(run_with_home "$fixture" "$FAKE_PATH")
eq "${result#*|}" "" "leaves CATALINA_HOME unset"
[[ ! -e "$fixture/call-count" ]] && ok "does not ask mise" || bad "does not ask mise"
[[ ! -e "$fixture/.cache/zsh/init/catalina-home.zsh" ]] && ok "creates no cache file" || bad "creates no cache file"

### first run: no cache yet, gets created ###
echo "first run creates the cache"

fixture="$WORK/first-run"
with_tomcat "$fixture"
result=$(run_with_home "$fixture" "$FAKE_PATH")
eq "${result#*|}" "/fake/tomcat-9" "sets CATALINA_HOME to the directory above catalina.sh's bin/"
eq "$(cat "$fixture/call-count")" "1" "asks mise exactly once"
[[ -s "$fixture/.cache/zsh/init/catalina-home.zsh" ]] && ok "leaves a non-empty cache file behind" \
  || bad "leaves a non-empty cache file behind"

### second run: fresh cache is reused, not regenerated ###
echo "fresh cache is reused"

fixture="$WORK/fresh-cache"
with_tomcat "$fixture"
run_with_home "$fixture" "$FAKE_PATH" >/dev/null # first run: creates the cache
result=$(run_with_home "$fixture" "$FAKE_PATH") # second run: should reuse it
eq "${result#*|}" "/fake/tomcat-9" "still sets CATALINA_HOME correctly"
eq "$(cat "$fixture/call-count")" "1" "does not ask mise again"

### stale cache (installs dir newer than the cache) is regenerated ###
echo "stale cache is regenerated"

fixture="$WORK/stale-cache"
with_tomcat "$fixture"
run_with_home "$fixture" "$FAKE_PATH" >/dev/null # first run: creates the cache
touch -t 203001010000 "$fixture/.local/share/mise/installs/tomcat" # simulate a newer install
result=$(FAKE_CATALINA_SH=/fake/tomcat-10/bin/catalina.sh run_with_home "$fixture" "$FAKE_PATH")
eq "${result#*|}" "/fake/tomcat-10" "picks up the regenerated value"
eq "$(cat "$fixture/call-count")" "2" "asks mise again"

### Changing the selection without installing anything refreshes the cache ###
echo "mise selection change"

fixture="$WORK/selection-change"
with_tomcat "$fixture"
mkdir -p "$fixture/.config/mise"
touch "$fixture/.config/mise/config.toml"
result=$(FAKE_CATALINA_SH="/fake/9.0.88/apache-tomcat-9.0.88/bin/catalina.sh" run_with_home "$fixture" "$FAKE_PATH" "" "" base)
eq "$result" "/fake/9.0.88/apache-tomcat-9.0.88|$fixture/.local/state/tomcat/9.0.88" "exports the default versioned base"
touch -t 200001010000 "$fixture/.config/mise" "$fixture/.local/share/mise/installs/tomcat"
touch -t 203001010000 "$fixture/.config/mise/config.toml"
result=$(FAKE_CATALINA_SH="/fake/10.1.63/apache-tomcat-10.1.63/bin/catalina.sh" run_with_home "$fixture" "$FAKE_PATH" "" "$fixture/state with spaces" base)
eq "$result" "/fake/10.1.63/apache-tomcat-10.1.63|$fixture/state with spaces/tomcat/10.1.63" "refreshes home and derives base under XDG_STATE_HOME"
touch -t 200001010000 "$fixture/.config/mise/config.toml"
result=$(run_with_home "$fixture" "$FAKE_PATH" "" "$fixture/other-state" base)
eq "$result" "/fake/10.1.63/apache-tomcat-10.1.63|$fixture/other-state/tomcat/10.1.63" "derives base using current state root on a cache hit"
eq "$(cat "$fixture/call-count")" "2" "does not resolve again on a cache hit"
touch -t 203001010000 "$fixture/.config/mise/config.toml"
result=$(FAKE_CATALINA_SH= run_with_home "$fixture" "$FAKE_PATH" "" "" base)
eq "$result" "|" "does not reuse stale home or base when selection fails"

### empty (zero-byte) cache file is treated as missing ###
echo "empty cache file is regenerated"

fixture="$WORK/empty-cache"
with_tomcat "$fixture"
mkdir -p "$fixture/.cache/zsh/init"
: > "$fixture/.cache/zsh/init/catalina-home.zsh" # zero-byte, as if a write got cut short
result=$(run_with_home "$fixture" "$FAKE_PATH")
eq "${result#*|}" "/fake/tomcat-9" "regenerates rather than trusting an empty cache"
eq "$(cat "$fixture/call-count")" "1" "asks mise to regenerate it"

### mise knows no catalina.sh ###
echo "mise has no catalina.sh"

fixture="$WORK/no-catalina"
with_tomcat "$fixture"
result=$(FAKE_CATALINA_SH= run_with_home "$fixture" "$FAKE_PATH")
eq "${result#*|}" "" "leaves CATALINA_HOME unset"
[[ ! -s "$fixture/.cache/zsh/init/catalina-home.zsh" ]] && ok "caches no empty answer" \
  || bad "caches no empty answer"

### CATALINA_HOME with a space round-trips through the cache ###
echo "path with a space"

fixture="$WORK/space-path"
with_tomcat "$fixture"
result=$(FAKE_CATALINA_SH="/fake/tomcat home/bin/catalina.sh" run_with_home "$fixture" "$FAKE_PATH")
eq "${result#*|}" "/fake/tomcat home" "quotes and unquotes the path correctly through the cache file"

### XDG_CACHE_HOME is respected ###
echo "XDG_CACHE_HOME"

fixture="$WORK/xdg-cache"
with_tomcat "$fixture"
HOME="$fixture" PATH="$FAKE_PATH" SCRIPT="$SCRIPT" XDG_CACHE_HOME="$fixture/xdg-cache" \
  XDG_DATA_HOME="" MISE_DATA_DIR="" JAVA_HOME="" CATALINA_HOME="" zsh -c 'source "$SCRIPT"' >/dev/null
[[ -s "$fixture/xdg-cache/zsh/init/catalina-home.zsh" ]] && ok "writes the cache under \$XDG_CACHE_HOME" \
  || bad "writes the cache under \$XDG_CACHE_HOME"
[[ ! -e "$fixture/.cache" ]] && ok "does not also write it under \$HOME/.cache" \
  || bad "does not also write it under \$HOME/.cache"

### MISE_DATA_DIR is respected ###
echo "MISE_DATA_DIR"

fixture="$WORK/mise-data-dir"
mkdir -p "$fixture/custom-mise/installs/tomcat"
result=$(HOME="$fixture" PATH="$FAKE_PATH" SCRIPT="$SCRIPT" MISE_DATA_DIR="$fixture/custom-mise" \
  XDG_CACHE_HOME="" XDG_DATA_HOME="" JAVA_HOME="" CATALINA_HOME="" zsh -c '
  source "$SCRIPT"; print -r -- "$CATALINA_HOME"')
eq "$result" "/fake/tomcat-9" "finds mise's tomcat installs under \$MISE_DATA_DIR"

### JDK<major>_HOME: each Java version mise installed, for Gradle toolchains ###
echo "JDK<major>_HOME"

# Runs the plugin with $1 as $HOME ($2 as MISE_DATA_DIR), echoing JDK8/11/17/21_HOME.
run_jdks() {
  HOME="$1" PATH="$FAKE_PATH" SCRIPT="$SCRIPT" XDG_CACHE_HOME="" XDG_DATA_HOME="" MISE_DATA_DIR="${2-}" \
    JAVA_HOME="" CATALINA_HOME="" JDK8_HOME="" JDK11_HOME="" JDK17_HOME="" JDK21_HOME="" zsh -c '
    source "$SCRIPT"; print -r -- "$JDK8_HOME|$JDK11_HOME|$JDK17_HOME|$JDK21_HOME"'
}

fixture="$WORK/jdks-none"
mkdir -p "$fixture/.local/share/mise/installs/java"
eq "$(run_jdks "$fixture")" "|||" "sets none without a JDK installed"

# As mise lays them out, with this machine's four.
fixture="$WORK/jdks"
java_dir="$fixture/.local/share/mise/installs/java"
mkdir -p "$java_dir/"{temurin-21.0.6+7.0.LTS,temurin-17.0.7+7,temurin-11.0.18+10,zulu-8.78.0.19}
eq "$(run_jdks "$fixture")" "$java_dir/zulu-8.78.0.19|$java_dir/temurin-11.0.18+10|$java_dir/temurin-17.0.7+7|$java_dir/temurin-21.0.6+7.0.LTS" \
  "one per major version, whatever the vendor"

# mise's alias links point at a real install, and temurin-latest isn't a version.
ln -s temurin-17.0.7+7 "$java_dir/temurin-17"
ln -s temurin-21.0.6+7.0.LTS "$java_dir/temurin-latest"
mkdir -p "$java_dir/temurin-17.0.20+8"
eq "$(run_jdks "$fixture" | cut -d'|' -f3)" "$java_dir/temurin-17.0.20+8" \
  "picks the newest of a version (17.0.20, not the lexicographically-last 17.0.7), skipping alias links"
ln -s temurin-21.0.6+7.0.LTS "$java_dir/temurin-99"
result=$(HOME="$fixture" PATH="$FAKE_PATH" SCRIPT="$SCRIPT" XDG_DATA_HOME="" MISE_DATA_DIR="" JDK99_HOME="" zsh -c 'source "$SCRIPT"; print -r -- "$JDK99_HOME"')
eq "$result" "" "exports nothing for a link, whatever it's named"
mkdir -p "$java_dir/corretto-17.0.9.8.1"
eq "$(run_jdks "$fixture" | cut -d'|' -f3)" "$java_dir/temurin-17.0.20+8" "the newest across vendors too"

fixture="$WORK/jdks-old-style"
mkdir -p "$fixture/.local/share/mise/installs/java/adoptopenjdk-1.8.0_292"
eq "$(run_jdks "$fixture" | cut -d'|' -f1)" "$fixture/.local/share/mise/installs/java/adoptopenjdk-1.8.0_292" "reads 1.8.0 as Java 8"

fixture="$WORK/jdks-mise-data-dir"
mkdir -p "$fixture/custom-mise/installs/java/temurin-17.0.7+7"
eq "$(run_jdks "$fixture" "$fixture/custom-mise" | cut -d'|' -f3)" "$fixture/custom-mise/installs/java/temurin-17.0.7+7" \
  "finds them under \$MISE_DATA_DIR"

fixture="$WORK/jdks-no-java"
mkdir -p "$fixture/.local/share/mise/installs/java/temurin-17.0.7+7"
result=$(HOME="$fixture" PATH="/bin" SCRIPT="$SCRIPT" XDG_DATA_HOME="" MISE_DATA_DIR="" JDK17_HOME="" zsh -c 'source "$SCRIPT"; print -r -- "$JDK17_HOME"')
eq "$result" "" "sets nothing without java on PATH"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
