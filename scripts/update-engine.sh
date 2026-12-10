#!/usr/bin/env bash
# update-engine.sh — the engine (career-ops) is pinned to the version in
# engine.version, so everyone who clones this repo gets the same tested setup.
#   ./jobs update                     show your version and the newest release
#   ./jobs update career-ops-v1.42.0  switch to that version
# Your files in my-data/ are not touched by an engine update.

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

pinned="$(engine_tag)"
latest="$(git ls-remote --tags --refs "$ENGINE_REPO" 'career-ops-v*' 2>/dev/null \
  | sed 's#.*refs/tags/career-ops-v##' | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)"

if [ $# -eq 0 ]; then
  echo "Pinned engine version : $pinned"
  if [ -n "$latest" ]; then
    echo "Newest release        : career-ops-v$latest"
    if [ "career-ops-v$latest" != "$pinned" ]; then
      echo
      echo "To update:  ./jobs update career-ops-v$latest"
      echo "Release notes: https://github.com/career-ops-hq/career-ops/releases"
    else
      ok "You are on the newest release."
    fi
  else
    warn "Could not reach GitHub to check for releases."
  fi
  exit 0
fi

new="$1"
case "$new" in career-ops-v*) ;; *) die "Give the full tag, for example career-ops-v$latest" ;; esac
git ls-remote --exit-code --tags "$ENGINE_REPO" "refs/tags/$new" >/dev/null 2>&1 \
  || die "$new does not exist. See https://github.com/career-ops-hq/career-ops/releases"

printf '%s\n' "$new" > "$ROOT/engine.version"
ok "engine.version set to $new (was $pinned)"
bash "$ROOT/scripts/setup.sh" --yes || die "Setup failed after the update. Go back with: ./jobs update $pinned"
echo
echo "If everything works, save the new pin for everyone who uses this repo:"
echo "  git add engine.version && git commit -m \"Engine $new\" && git push"
