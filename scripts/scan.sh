#!/usr/bin/env bash
# scan.sh — searches every enabled source in my-data/portals.yml.
# Uses no Claude tokens: it calls public job APIs and boards directly.
# New jobs land in my-data/data/pipeline.md; the log is my-data/data/scan.log.
#   ./jobs scan            scan now (my-data/portals.yml)
#   ./jobs scan --verify   also drop postings that are already closed (slower)
#   ./jobs scan monthly    scan my-data/portals-monthly.yml instead (Google Jobs)

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

require_engine
use_node
mkdir -p "$DATA_DIR/data"
log="$DATA_DIR/data/scan.log"

if [ "${1:-}" = "monthly" ]; then
  shift
  [ -f "$DATA_DIR/portals-monthly.yml" ] \
    || die "my-data/portals-monthly.yml does not exist yet (see docs/FIRST-RUN.md, prompt 3)."
  export CAREER_OPS_PORTALS="$DATA_DIR/portals-monthly.yml"
fi

cd "$ENGINE_DIR" || die "engine/ is missing."
{
  printf '\n===== scan %s =====\n' "$(date '+%Y-%m-%d %H:%M')"
  node scan.mjs "$@"
} >> "$log" 2>&1
status=$?

if [ -t 1 ]; then
  tail -n 25 "$log"
  echo
  echo "Full log: my-data/data/scan.log   New jobs: my-data/data/pipeline.md"
fi
exit $status
