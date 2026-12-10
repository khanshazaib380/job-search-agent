#!/usr/bin/env bash
# start.sh — opens Claude Code inside the engine, reading your data from my-data/.
#   ./jobs start                 normal session
#   ./jobs start --model sonnet  any extra arguments go to claude

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

require_engine
use_node
command -v claude >/dev/null 2>&1 \
  || die "Claude Code is not installed: curl -fsSL https://claude.ai/install.sh | bash"
warn_api_key

cd "$ENGINE_DIR" || die "engine/ is missing."
# The engine lives in engine/ but your files are in my-data/: give Claude
# read and write access to both. (--add-dir goes last: it takes a list.)
exec claude "$@" --add-dir "$DATA_DIR"
