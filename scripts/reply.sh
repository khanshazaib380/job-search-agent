#!/usr/bin/env bash
# reply.sh — log an employer reply so reply rates become measurable. Free, no mailbox access.
#   ./jobs reply            paste the email text when asked (Ctrl-D to finish)
#   ./jobs reply --file x   read the email from a text file
# It classifies the reply and asks before changing your tracker.

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"
require_engine
use_node
cd "$ENGINE_DIR" || die "engine/ is missing."
node paste-reply.mjs "$@" || die "paste-reply failed."
node reply-watch.mjs
