# Sourced by every hook in this directory, and called as its last act.
#
# `core.hooksPath` substitutes for hooks rather than adding to them: the moment this
# repository points that setting at `.githooks`, every hook the machine had configured
# elsewhere stops running. On the maintainer's machine that setting already exists and
# holds a guard refusing any commit not authored by the project's public GitHub identity
# (a private address would otherwise be published silently). Disarming that in order to
# count characters in a subject would be a poor trade.
#
# So `tools/install-git-hooks.mjs` records what `core.hooksPath` said before it changed
# it, in `badlen.hooksPath.inherited` in this repository's own config, and every hook
# here hands over to it once its own check has passed. Nothing is replaced: this
# directory is inserted in front of whatever was there.
#
# The fallback is `.git/hooks`, the location git would have used had no `core.hooksPath`
# existed at all, so a hook a contributor wrote for themselves keeps running too.
delegate() {
  name="$1"
  shift

  inherited=$(git config --get badlen.hooksPath.inherited)
  if [ -n "$inherited" ] && [ -x "$inherited/$name" ]; then
    exec "$inherited/$name" "$@"
  fi

  own="$(git rev-parse --git-common-dir)/hooks/$name"
  if [ -x "$own" ]; then
    exec "$own" "$@"
  fi

  exit 0
}
