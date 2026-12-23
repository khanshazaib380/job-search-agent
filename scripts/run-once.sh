#!/usr/bin/env bash
# run-once.sh — runs the full daily cycle once, then removes its own one-off launchd agent so it cannot fire again next year.
#   run-once.sh                    scan + Europe (default, as before)
#   run-once.sh --scan --europe --sweep    any daily-run.sh flags
# Added 2026-12-18: keeps the Mac awake (caffeinate), writes a before-snapshot and a detailed run report
# (scripts/run-report.mjs), and keeps a time-stamped copy of the digest.
LABEL="com.job-search-agent.once"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/my-data"
STAMP="$(date +%Y-%m-%d-%H%M)"
# launchd has no nvm on PATH: load it the same way daily-run.sh does
. "$ROOT/scripts/lib.sh"; use_node
[ "$#" -gt 0 ] || set -- --scan --europe
SNAP="$DATA/data/run-report-snapshot.json"
[ -f "$ROOT/scripts/run-report.mjs" ] && node "$ROOT/scripts/run-report.mjs" --snapshot "$SNAP" || echo "run report: snapshot skipped"
caffeinate -i bash "$ROOT/scripts/daily-run.sh" "$@"
code=$?
if [ -f "$ROOT/scripts/run-report.mjs" ]; then
  node "$ROOT/scripts/run-report.mjs" --snapshot "$SNAP" --out "$DATA/output/run-report-$STAMP.md" --exit-code "$code" || echo "run report: failed"
fi
[ -f "$DATA/output/digest-latest.md" ] && cp "$DATA/output/digest-latest.md" "$DATA/output/digest-$STAMP.md"
# delete the file first: bootout stops this very script, so anything after it would not run
rm -f "$PLIST"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
exit $code
