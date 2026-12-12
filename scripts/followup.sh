#!/usr/bin/env bash
# followup.sh — runs the engine's follow-up sweep with the right Node and PATH.
# Writes DRAFTS to my-data/output/followup-drafts-DATE.md. Sends nothing.
# Scheduled Mon/Thu 09:00 by ./jobs daily-schedule. Manual: ./jobs followup

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
unset ANTHROPIC_API_KEY
require_engine
use_node
cd "$ENGINE_DIR" || die "engine/ is missing."
exec bash scripts/followup-sweep.sh
