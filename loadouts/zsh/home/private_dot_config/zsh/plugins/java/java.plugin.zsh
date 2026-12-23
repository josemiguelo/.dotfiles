(( $+commands[java] )) || return

# mise exports JAVA_HOME itself for the java in use.

# tomcat has no CATALINA_HOME of its own under mise; asking `mise which` forks
# mise on every startup, so cache the home selected from the home directory.
# This instance is shared across worktrees; a project's mise config isn't
# part of its selection.
_tomcat_installs="${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}/installs/tomcat"
if [[ -d $_tomcat_installs ]]; then
  _catalina_cache="${XDG_CACHE_HOME:-$HOME/.cache}/zsh/init/catalina-home.zsh"
  _mise_config="${MISE_GLOBAL_CONFIG_FILE:-${MISE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/mise}/config.toml}"
  if [[ ! -s $_catalina_cache || $_tomcat_installs -nt $_catalina_cache ||
        $_mise_config -nt $_catalina_cache || $_mise_config:h -nt $_catalina_cache ]]; then
    [[ -d ${_catalina_cache:h} ]] || mkdir -p ${_catalina_cache:h}
    _catalina_sh=$(mise -C "$HOME" which catalina.sh 2>/dev/null)
    if [[ -n $_catalina_sh ]]; then
      print -r -- "export CATALINA_HOME=${(q)${_catalina_sh:h:h}}" >| "$_catalina_cache"
    else
      rm -f -- "$_catalina_cache"
      unset CATALINA_HOME CATALINA_BASE
    fi
    unset _catalina_sh
  fi
  if [[ -s $_catalina_cache ]]; then
    source "$_catalina_cache"
    # Keep mutable config, including private bin/setenv.sh, outside mise and chezmoi.
    export CATALINA_BASE="${XDG_STATE_HOME:-$HOME/.local/state}/tomcat/${${CATALINA_HOME:h}:t}"
  fi
  unset _catalina_cache _mise_config
fi
unset _tomcat_installs

# Gradle doesn't look in mise's installs for toolchains; ~/.gradle/gradle.properties
# reads them from JDK<major>_HOME (org.gradle.java.installations.fromEnv): one per
# Java version mise installed, the newest of each, whatever the vendor. A glob, not
# `mise ls`, so startup doesn't fork mise; (/) leaves out mise's alias links
# (temurin-17, zulu-latest). The version follows the vendor (temurin-17.0.7+7,
# zulu-8.78.0.19); an old-style 1.8.0 is Java 8.
_jdks=()
for _jdk in "${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}"/installs/java/*(/N); do
  _jdk_version=${${_jdk:t}##*-}
  [[ $_jdk_version == [0-9]* ]] && _jdks+=("$_jdk_version $_jdk")
done
# Oldest first, numbers compared as numbers (17.0.20 after 17.0.7), so the newest is exported last.
for _jdk in ${(on)_jdks}; do
  _jdk_version=${${_jdk%% *}#1.}
  export "JDK${_jdk_version%%[^0-9]*}_HOME=${_jdk#* }"
done
unset _jdk _jdks _jdk_version
