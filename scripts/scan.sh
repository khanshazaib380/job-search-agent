#!/usr/bin/env bash
# scan.sh — searches every enabled source in my-data/portals.yml.
# Uses no Claude tokens: it calls public job APIs and boards directly.
# New jobs land in my-data/data/pipeline.md; the log is my-data/data/scan.log.
#   ./jobs scan                    scan now (my-data/portals.yml: Germany, exactly as always)
#   ./jobs scan --verify           also drop postings that are already closed (slower)
#   ./jobs scan monthly            scan my-data/portals-monthly.yml instead (Google Jobs)
#   ./jobs scan --no-addon         skip the extra LinkedIn step (treg, and Apify outside Germany) that follows a scan
# Europe (free sources only; Apify stays off outside Germany; settings in my-data/config/europe.yml):
#   ./jobs scan --countries NL,SE  one or more countries (codes in europe.yml)
#   ./jobs scan --europe           every country marked default_europe
#   ./jobs scan --europe --sweep   also sweep thousands of public ATS boards (about 10-20 min; --sweep=full is longer)
#   ./jobs coverage                how well each country is covered (read it before trusting a result count)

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

# Europe flags are ours; everything else goes to the engine unchanged.
eu_args=(); pass=(); sweep=""; no_enrich=0; no_addon=0
while [ $# -gt 0 ]; do
  case "$1" in
    --europe)        eu_args+=("--europe") ;;
    --countries)     [ -n "${2:-}" ] || die "--countries needs a list, for example --countries NL,SE"
                     eu_args+=("--countries" "$2"); shift ;;
    --countries=*)   eu_args+=("$1") ;;
    --sweep)         sweep="quick" ;;
    --sweep=full)    sweep="full" ;;
    --no-enrich)     no_enrich=1 ;;
    --no-addon)      no_addon=1 ;;
    *)               pass+=("$1") ;;
  esac
  shift
done

europe=0
if [ "${#eu_args[@]}" -gt 0 ]; then
  [ -f "$DATA_DIR/config/europe.yml" ] || die "my-data/config/europe.yml is missing (it holds the country packs)."
  portals_file="$(node "$ROOT/scripts/europe/build-portals.mjs" "${eu_args[@]}" --emit-path)" \
    || die "Could not build the Europe search config (see the message above)."
  if [ -n "$portals_file" ]; then
    export CAREER_OPS_PORTALS="$portals_file"
    europe=1
    [ -t 1 ] && echo "Europe scan: ${eu_args[*]} (free sources only; Apify is off outside Germany)."
  fi
elif [ -n "$sweep" ]; then
  die "--sweep needs --countries or --europe."
fi

cd "$ENGINE_DIR" || die "engine/ is missing."
scan_out="$DATA_DIR/data/cache/europe-last-scan.txt"
sweep_out="$DATA_DIR/data/cache/europe-last-sweep.txt"
mkdir -p "$DATA_DIR/data/cache"

{
  printf '\n===== scan %s =====\n' "$(date '+%Y-%m-%d %H:%M')"
  if [ "$europe" = "1" ]; then
    node scan.mjs ${pass[@]+"${pass[@]}"} 2>&1 | tee "$scan_out"
    status="${PIPESTATUS[0]}"
    if [ -n "$sweep" ]; then
      printf '\n===== ATS sweep (%s) %s =====\n' "$sweep" "$(date '+%Y-%m-%d %H:%M')"
      if [ "$sweep" = "full" ]; then
        node scan-ats-full.mjs --since 14 --resume-if-compatible 2>&1 | tee "$sweep_out"
      else
        node scan-ats-full.mjs --since 14 --ats greenhouse,lever,ashby,workable,smartrecruiters --limit 600 2>&1 | tee "$sweep_out"
      fi
    else
      rm -f "$sweep_out"
    fi
  else
    node scan.mjs ${pass[@]+"${pass[@]}"}
    status=$?
  fi
} >> "$log" 2>&1
status="${status:-0}"

# Extra LinkedIn sources (treg free search for Germany; in Europe scans also Apify for one more country a day). Runs after the normal
# scan with its own generated config, so it cannot change or break it. Skipped for monthly and for any other engine flag
# (--dry-run, --company, ...), which this step would not honour.
if [ "$no_addon" = "0" ] && [ -f "$DATA_DIR/local/addon-config.mjs" ] && { [ "${#pass[@]}" -eq 0 ] || [ "${pass[*]}" = "--verify" ]; } \
   && [ "${CAREER_OPS_PORTALS:-}" != "$DATA_DIR/portals-monthly.yml" ]; then
  {
    printf '\n===== add-on sources %s =====\n' "$(date '+%Y-%m-%d %H:%M')"
    if addon_file="$(node "$DATA_DIR/local/addon-config.mjs")"; then
      CAREER_OPS_PORTALS="$addon_file" node scan.mjs ${pass[@]+"${pass[@]}"} || echo "add-on scan failed (the main scan is unaffected)"
    else
      echo "add-on config failed (the main scan is unaffected)"
    fi
  } >> "$log" 2>&1
fi

if [ "$europe" = "1" ] && [ "$no_enrich" = "0" ]; then
  {
    node "$ROOT/scripts/europe/enrich.mjs"
    node "$ROOT/scripts/europe/coverage.mjs" "${eu_args[@]}" --md --compact
  } 2>&1 | tee -a "$log"
fi

# Sort the queue right after every scan (2026-12-19): sync the new jobs into the batch input, refresh source stats, then
# put back-end / Node / TypeScript / student titles first. Free, no model use. Skipped while a daily run holds the lock
# (it sorts for itself) and when the scan found nothing to sync. A failure here never fails the scan.
if [ ! -d "$DATA_DIR/data/.daily-run.lock" ]; then
  {
    printf '\n===== sort queue %s =====\n' "$(date '+%Y-%m-%d %H:%M')"
    node sync-batch-input.mjs \
      && node "$ROOT/scripts/source-stats.mjs" \
      && node "$ROOT/scripts/prioritize-queue.mjs" \
      || echo "queue sort after scan failed (the daily run sorts again)"
  } >> "$log" 2>&1
fi

if [ -t 1 ]; then
  tail -n 25 "$log"
  echo
  echo "Full log: my-data/data/scan.log   New jobs: my-data/data/pipeline.md"
  [ "$europe" = "1" ] && echo "Coverage: ./jobs coverage   Details per posting: my-data/data/europe-index.tsv"
fi
exit "$status"
