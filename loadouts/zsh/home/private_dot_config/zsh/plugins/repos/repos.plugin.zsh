# gclone [git clone options] <url> [<dir>]: git clone, plus a home for the
# repo (~/Repos/<host>/<owner>/<repo>); the command in ~/.local/bin
# (loadouts/repos/.loadout/bin/gclone.ts) says how. zsh only because a
# program can't cd its shell: the command prints the folder to cd into, and
# nothing when there's none.
gclone() {
  local dir
  dir=$(command gclone "$@") || return
  [[ -z $dir ]] || cd -- "$dir"
}
