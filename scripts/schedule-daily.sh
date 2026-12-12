#!/usr/bin/env bash
# schedule-daily.sh — turns on the unattended prep jobs (macOS launchd).
#   ./jobs daily-schedule              on: prep Mon–Fri 07:50, follow-ups Mon/Thu 09:00,
#                                      Google Jobs scan on the 1st at 08:00
#   ./jobs daily-schedule 08:10        on, with the prep at another time
#   ./jobs daily-schedule off          off
#   ./jobs daily-schedule status
#
# Needs the Mac awake and logged in; a run missed while asleep happens on wake.
# The 07:30 scan from ./jobs schedule keeps running; prep starts 20 minutes later.
# None of these jobs submit or send anything.

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"
[ "$(uname -s)" = "Darwin" ] || die "This scheduler is for macOS."

DOMAIN="gui/$(id -u)"
AGENTS="$HOME/Library/LaunchAgents"
L_DAILY="com.job-search-agent.daily"
L_FOLLOW="com.job-search-agent.followup"
L_MONTHLY="com.job-search-agent.scan-monthly"
arg="${1:-07:50}"

off_one() {
  launchctl bootout "$DOMAIN/$1" 2>/dev/null
  rm -f "$AGENTS/$1.plist"
}

case "$arg" in
  off)
    for l in "$L_DAILY" "$L_FOLLOW" "$L_MONTHLY"; do off_one "$l"; done
    ok "Daily prep, follow-up sweep and monthly scan turned off."; exit 0 ;;
  status)
    for l in "$L_DAILY" "$L_FOLLOW" "$L_MONTHLY"; do
      if launchctl print "$DOMAIN/$l" >/dev/null 2>&1; then ok "$l is ON"; else warn "$l is OFF"; fi
    done; exit 0 ;;
esac
case "$arg" in
  [0-2][0-9]:[0-5][0-9]) hour=$((10#${arg%%:*})); minute=$((10#${arg##*:})) ;;
  *) die "Use a time like 07:50, or 'off' / 'status'." ;;
esac
[ "$hour" -le 23 ] || die "Hour must be 00–23."

require_engine
mkdir -p "$AGENTS" "$DATA_DIR/data"

# install LABEL SCRIPT [ARG] INTERVALS_XML
install_one() {
  label="$1"; script="$2"; sarg="$3"; intervals="$4"
  extra=""; [ -n "$sarg" ] && extra="
    <string>$sarg</string>"
  cat > "$AGENTS/$label.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$ROOT/scripts/$script</string>$extra
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>StartCalendarInterval</key>
  <array>$intervals
  </array>
  <key>StandardOutPath</key><string>$DATA_DIR/data/$label.launchd.log</string>
  <key>StandardErrorPath</key><string>$DATA_DIR/data/$label.launchd.log</string>
</dict>
</plist>
EOF
  launchctl bootout "$DOMAIN/$label" 2>/dev/null
  launchctl bootstrap "$DOMAIN" "$AGENTS/$label.plist" || die "launchctl could not load $label"
}

weekdays=""
for d in 1 2 3 4 5; do
  weekdays="$weekdays
    <dict><key>Weekday</key><integer>$d</integer><key>Hour</key><integer>$hour</integer><key>Minute</key><integer>$minute</integer></dict>"
done
install_one "$L_DAILY" daily-run.sh "" "$weekdays"
ok "Daily prep ON: Monday–Friday at $(printf '%02d:%02d' "$hour" "$minute")."

follow=""
for d in 1 4; do
  follow="$follow
    <dict><key>Weekday</key><integer>$d</integer><key>Hour</key><integer>9</integer><key>Minute</key><integer>0</integer></dict>"
done
install_one "$L_FOLLOW" followup.sh "" "$follow"
ok "Follow-up draft sweep ON: Monday and Thursday at 09:00."

monthly='
    <dict><key>Day</key><integer>1</integer><key>Hour</key><integer>8</integer><key>Minute</key><integer>0</integer></dict>'
install_one "$L_MONTHLY" scan.sh monthly "$monthly"
ok "Google Jobs scan ON: 1st of each month at 08:00."

echo "  Test the prep now (no Claude):  ./jobs daily --dry-run"
echo "  Logs: my-data/data/daily-run.log   Review file: my-data/output/digest-latest.md"
