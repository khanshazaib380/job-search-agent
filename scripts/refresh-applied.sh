#!/usr/bin/env bash
# refresh-applied.sh — rewrites my-data/output/applied.md whenever data/applications.md changes.
# Started by the launchd agent com.job-search-agent.applied (WatchPaths). Free; reads the tracker, writes only applied.md.
. "$(dirname "$0")/lib.sh"
use_node
node "$ROOT/scripts/applied-view.mjs" >/dev/null
