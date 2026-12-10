#!/usr/bin/env bash
# doctor.sh — shows what is installed and what is still missing.

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

step "Tools"
for tool in git gh code claude; do
  if command -v "$tool" >/dev/null 2>&1; then ok "$tool"; else warn "$tool not found"; fi
done
if load_nvm; then ok "nvm $(nvm --version)"; else warn "nvm not installed"; fi
warn_api_key

step "Engine"
if [ -d "$ENGINE_DIR/.git" ]; then
  have="$(git -C "$ENGINE_DIR" describe --tags --exact-match 2>/dev/null || echo unknown)"
  if [ "$have" = "$(engine_tag)" ]; then ok "career-ops $have"; else warn "engine is $have, pinned is $(engine_tag): run ./jobs setup"; fi
else
  warn "engine not installed: run ./jobs setup"
  exit 0
fi

step "Your data (my-data/)"
for f in cv.md config/profile.yml modes/_profile.md modes/_custom.md portals.yml; do
  if [ -f "$DATA_DIR/$f" ]; then ok "$f"; else warn "$f missing"; fi
done
docs="$(find "$DATA_DIR/documents" -maxdepth 1 -type f ! -name 'README.md' ! -name '.*' 2>/dev/null | wc -l | tr -d ' ')"
ok "documents/: $docs file(s)"

step "Engine health check"
use_node
( cd "$ENGINE_DIR" && node doctor.mjs ) || true
