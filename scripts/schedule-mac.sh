#!/usr/bin/env bash
# schedule-mac.sh — runs `./jobs scan` automatically on weekday mornings (macOS).
#   ./jobs schedule              turn on, Monday–Friday at 07:30
#   ./jobs schedule 08:15        turn on at another time
#   ./jobs schedule off          turn off
#   ./jobs schedule status       show whether it is on
#   ./jobs schedule --europe     scan Germany + all Europe (also: --countries NL,SE, --sweep); a time may come first: ./jobs schedule 07:30 --europe
#
# The Mac must be awake: a scan missed while it slept runs once when it wakes.
# The scan is free (no Claude tokens). Scoring happens when you start Claude.

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

[ "$(uname -s)" = "Darwin" ] || die "This scheduler is for macOS. On Linux use cron (see README)."

LABEL="com.job-search-agent.scan"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"
arg="07:30"; SCAN_ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --europe|--sweep|--sweep=full) SCAN_ARGS+=("$1") ;;
    --countries) [ -n "${2:-}" ] || die "--countries needs a list, for example --countries NL,SE"; SCAN_ARGS+=("--countries" "$2"); shift ;;
    --countries=*) SCAN_ARGS+=("$1") ;;
    *) arg="$1" ;;
  esac
  shift
done
scan_xml=""
for a in ${SCAN_ARGS[@]+"${SCAN_ARGS[@]}"}; do scan_xml="$scan_xml
    <string>$a</string>"; done

case "$arg" in
  off)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
    rm -f "$PLIST"
    ok "Morning scan turned off."
    exit 0 ;;
  status)
    if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
      ok "Morning scan is ON ($PLIST)"
    else
      warn "Morning scan is OFF"
    fi
    exit 0 ;;
esac

case "$arg" in
  [0-2][0-9]:[0-5][0-9]) hour="${arg%%:*}"; minute="${arg##*:}" ;;
  *) die "Use a time like 07:30, or 'off' / 'status'." ;;
esac
hour=$((10#$hour)); minute=$((10#$minute))
[ "$hour" -le 23 ] || die "Hour must be 00–23."

case "$ROOT" in
  "$HOME/Documents"*|"$HOME/Desktop"*|"$HOME/Downloads"*)
    warn "This repo is inside Documents/Desktop/Downloads. macOS blocks background"
    warn "jobs there unless you grant Full Disk Access. Easiest fix: move the repo to"
    warn "$HOME/code/job-search-agent and run ./jobs schedule again." ;;
esac

require_engine
mkdir -p "$HOME/Library/LaunchAgents" "$DATA_DIR/data"

intervals=""
for day in 1 2 3 4 5; do
  intervals="$intervals
    <dict><key>Weekday</key><integer>$day</integer><key>Hour</key><integer>$hour</integer><key>Minute</key><integer>$minute</integer></dict>"
done

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$ROOT/scripts/scan.sh</string>$scan_xml
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>StartCalendarInterval</key>
  <array>$intervals
  </array>
  <key>StandardOutPath</key><string>$DATA_DIR/data/scan.launchd.log</string>
  <key>StandardErrorPath</key><string>$DATA_DIR/data/scan.launchd.log</string>
</dict>
</plist>
EOF

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
launchctl bootstrap "$DOMAIN" "$PLIST" || die "launchctl could not load $PLIST"
ok "Morning scan ON: Monday–Friday at $(printf '%02d:%02d' "$hour" "$minute")."
echo "  Test it now with:  launchctl kickstart $DOMAIN/$LABEL"
echo "  Then look at:      my-data/data/scan.log"
