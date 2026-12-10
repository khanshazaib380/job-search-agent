#!/usr/bin/env bash
# Shared helpers for the job-search-agent scripts.
# Written for bash 3.2 (the version macOS ships), so: no associative arrays,
# no ${var,,}, no mapfile.

# shellcheck disable=SC2034  # variables used by the scripts that source this file
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENGINE_DIR="$ROOT/engine"
DATA_DIR="$ROOT/my-data"
STARTER_DIR="$ROOT/starter"
ENGINE_REPO="https://github.com/career-ops-hq/career-ops.git"
NVM_VERSION="v0.41.0"
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"

if [ -t 1 ]; then
  BOLD=$'\033[1m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; RED=$'\033[31m'; RESET=$'\033[0m'
else
  BOLD=""; GREEN=""; YELLOW=""; RED=""; RESET=""
fi

step() { printf '\n%s==> %s%s\n' "$BOLD" "$1" "$RESET"; }
ok()   { printf '%s  ✓ %s%s\n' "$GREEN" "$1" "$RESET"; }
warn() { printf '%s  ! %s%s\n' "$YELLOW" "$1" "$RESET"; }
die()  { printf '%s  ✗ %s%s\n' "$RED" "$1" "$RESET" >&2; exit 1; }

# ask "Question?"  -> returns 0 for yes. Honours YES=1 (the --yes flag).
ask() {
  if [ "${YES:-0}" = "1" ]; then return 0; fi
  printf '  ? %s [Y/n] ' "$1"
  read -r reply
  case "$reply" in n|N|no|NO|No) return 1 ;; *) return 0 ;; esac
}

engine_tag() {
  tr -d ' \t\r\n' < "$ROOT/engine.version"
}

# Load nvm into this shell. Returns 1 if nvm is not installed.
load_nvm() {
  if command -v nvm >/dev/null 2>&1; then return 0; fi
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    # nvm is not written for `set -u`; keep it out of strict mode.
    set +u
    # shellcheck disable=SC1091
    . "$NVM_DIR/nvm.sh"
    return 0
  fi
  return 1
}

# Switch to the Node version in .nvmrc (or keep the current Node with
# USE_SYSTEM_NODE=1). Exits with a message if that is not possible.
use_node() {
  if [ "${USE_SYSTEM_NODE:-0}" = "1" ]; then
    command -v node >/dev/null 2>&1 || die "No node on PATH (you passed --no-nvm)."
  else
    load_nvm || die "nvm is not installed. Run ./jobs setup first."
    nvm use --silent "$(tr -d ' \t\r\n' < "$ROOT/.nvmrc")" >/dev/null 2>&1 \
      || die "Node $(cat "$ROOT/.nvmrc") is not installed in nvm. Run ./jobs setup first."
  fi
  check_node_version
}

# career-ops needs Node ^22.13.0 or >=23.4.0.
check_node_version() {
  v="$(node -p 'process.versions.node' 2>/dev/null)" || die "node did not start."
  major="${v%%.*}"; rest="${v#*.}"; minor="${rest%%.*}"
  if [ "$major" -lt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -lt 13 ]; } \
     || { [ "$major" -eq 23 ] && [ "$minor" -lt 4 ]; }; then
    die "Node $v is too old: the engine needs 22.13+ (this repo uses $(cat "$ROOT/.nvmrc"))."
  fi
}

require_engine() {
  [ -d "$ENGINE_DIR/.git" ] || die "The engine is not installed yet. Run ./jobs setup first."
  [ -f "$ENGINE_DIR/.career-ops-data" ] || die "The engine is not linked to my-data/. Run ./jobs setup again."
}

warn_api_key() {
  if [ -n "${ANTHROPIC_API_KEY:-}" ]; then
    warn "ANTHROPIC_API_KEY is set in your shell. Claude Code would bill that API key"
    warn "instead of your Claude subscription. Remove it from ~/.zshrc unless you want that."
  fi
}
