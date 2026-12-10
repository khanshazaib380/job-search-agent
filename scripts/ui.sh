#!/usr/bin/env bash
# ui.sh — opens the engine's local web dashboard (tracker, pipeline, reports)
# in your browser. Optional, and marked experimental by career-ops.
# The first start installs its packages (about a minute). Stop it with Ctrl+C.

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

require_engine
use_node
cd "$ENGINE_DIR" || die "engine/ is missing."
if [ ! -d web/node_modules ]; then
  step "Installing the dashboard packages (first time only)"
  npm --prefix web ci --no-audit --no-fund --loglevel=error || die "Dashboard install failed."
fi
exec npm run ui
