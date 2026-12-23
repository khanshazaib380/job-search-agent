#!/usr/bin/env bash
# setup.sh — installs everything the job-search agent needs, in this folder.
#
#   ./jobs setup            interactive
#   ./jobs setup --yes      answer yes to every question
#   ./jobs setup --no-nvm   use the Node already on your PATH (22.13+)
#
# Safe to run again at any time: it never overwrites a file in my-data/.

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

YES=0
USE_SYSTEM_NODE=0
for arg in "$@"; do
  case "$arg" in
    -y|--yes) YES=1 ;;
    --no-nvm) USE_SYSTEM_NODE=1 ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) die "Unknown option: $arg (try --help)" ;;
  esac
done
export YES USE_SYSTEM_NODE

TAG="$(engine_tag)"
[ -n "$TAG" ] || die "engine.version is empty."

# ---------------------------------------------------------------------------
step "1/7 Basic tools"
for tool in git curl; do
  if command -v "$tool" >/dev/null 2>&1; then
    ok "$tool found"
  else
    die "$tool is missing. On macOS run:  xcode-select --install   then run this again."
  fi
done

# ---------------------------------------------------------------------------
step "2/7 Node.js (via nvm)"
if [ "$USE_SYSTEM_NODE" = "1" ]; then
  warn "--no-nvm: using $(command -v node || echo 'no node')"
else
  if ! load_nvm; then
    ask "nvm is not installed. Install nvm $NVM_VERSION now?" \
      || die "nvm is needed. See docs/SETUP-MAC.md, step 5."
    # The installer adds nvm to ~/.zshrc / ~/.bashrc. Make sure the file exists.
    case "${SHELL:-}" in */zsh) touch "$HOME/.zshrc" ;; */bash) touch "$HOME/.bashrc" ;; esac
    curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/$NVM_VERSION/install.sh" | bash \
      || die "nvm install failed."
    load_nvm || die "nvm installed but could not be loaded. Open a new terminal and run ./jobs setup again."
    ok "nvm $NVM_VERSION installed (open a new terminal later so 'nvm' works there too)"
  else
    ok "nvm $(nvm --version) found"
  fi
  want="$(tr -d ' \t\r\n' < "$ROOT/.nvmrc")"
  nvm install "$want" >/dev/null || die "nvm could not install Node $want."
  nvm use --silent "$want" >/dev/null || die "nvm could not switch to Node $want."
fi
check_node_version
ok "Node $(node -v), npm $(npm -v)"

# ---------------------------------------------------------------------------
step "3/7 Engine: career-ops $TAG"
if [ ! -d "$ENGINE_DIR/.git" ]; then
  git clone --quiet "$ENGINE_REPO" "$ENGINE_DIR" || die "Could not download career-ops."
  ok "downloaded career-ops into engine/"
fi
current="$(git -C "$ENGINE_DIR" describe --tags --exact-match 2>/dev/null || echo none)"
if [ "$current" != "$TAG" ]; then
  if [ -n "$(git -C "$ENGINE_DIR" status --porcelain --untracked-files=no)" ]; then
    die "engine/ has local edits. Your own changes belong in my-data/, not engine/. Undo them with: git -C engine stash"
  fi
  git -C "$ENGINE_DIR" fetch --quiet --tags origin || die "Could not reach GitHub."
  git -C "$ENGINE_DIR" -c advice.detachedHead=false checkout --quiet "$TAG" \
    || die "Version $TAG not found. Check engine.version."
  ok "engine switched to $TAG (was: $current)"
else
  ok "engine already on $TAG"
fi

# Our own engine changes that are not in a career-ops release yet (engine-patches/<tag>/*.patch, see its README).
# The folder named like the pinned tag goes on top of it. A patch that no longer applies is skipped with a warning, never fatal.
for patch in "$ROOT/engine-patches/$TAG"/*.patch; do
  [ -f "$patch" ] || continue
  pname="$(basename "$patch")"
  if git -C "$ENGINE_DIR" apply --check "$patch" >/dev/null 2>&1; then
    if git -C "$ENGINE_DIR" -c user.name="job-search-agent" -c user.email="noreply@localhost" am --quiet "$patch" >/dev/null 2>&1; then
      ok "applied engine patch $pname"
    else
      git -C "$ENGINE_DIR" am --abort >/dev/null 2>&1 || true
      warn "engine patch $pname failed to apply and was skipped."
    fi
  else
    warn "engine patch $pname does not apply to $TAG and was skipped (see engine-patches/README.md)."
  fi
done

# ---------------------------------------------------------------------------
step "4/7 Engine packages and the PDF browser (a few minutes the first time)"
( cd "$ENGINE_DIR" && npm install --no-audit --no-fund --loglevel=error ) \
  || die "npm install failed. Run it again; if it keeps failing, see README > Troubleshooting."
( cd "$ENGINE_DIR" && npx --yes playwright install chromium >/dev/null ) \
  || warn "Chromium for PDFs did not install. Later run: cd engine && npx playwright install chromium"
ok "packages installed"

# ---------------------------------------------------------------------------
step "5/7 Your personal folder: my-data/"
mkdir -p "$DATA_DIR"
added=0
# Copy each starter file only if it is not already in my-data/.
while IFS= read -r -d '' src; do
  rel="${src#"$STARTER_DIR"/}"
  dest="$DATA_DIR/$rel"
  if [ ! -e "$dest" ]; then
    mkdir -p "$(dirname "$dest")"
    cp "$src" "$dest"
    added=$((added + 1))
  fi
done < <(find "$STARTER_DIR" -type f ! -name '.DS_Store' -print0)
ok "starter files added: $added (existing files left untouched)"

for dir in data reports output documents jds config; do mkdir -p "$DATA_DIR/$dir"; done

# Point the engine at my-data/ (career-ops reads all personal files from there).
printf '../my-data\n' > "$ENGINE_DIR/.career-ops-data"
ok "engine linked to my-data/"

if [ ! -f "$DATA_DIR/.env" ]; then
  cp "$ENGINE_DIR/.env.example" "$DATA_DIR/.env"
  chmod 600 "$DATA_DIR/.env"
  ok "created my-data/.env for API keys (private, never committed)"
fi
if [ ! -f "$DATA_DIR/config/plugins.yml" ]; then
  cp "$ENGINE_DIR/config/plugins.example.yml" "$DATA_DIR/config/plugins.yml"
  ok "created my-data/config/plugins.yml (all plugins off)"
fi

# ---------------------------------------------------------------------------
step "6/7 Claude Code"
if command -v claude >/dev/null 2>&1; then
  ok "claude $(claude --version 2>/dev/null | head -1)"
  # The engine opens job pages and application forms through Playwright MCP.
  if claude mcp get playwright >/dev/null 2>&1; then
    ok "Playwright MCP is configured for Claude Code"
  elif ask "Add the Playwright browser tool (MCP) to Claude Code? Needed to check postings and fill forms."; then
    if claude mcp add --scope user playwright -- npx -y @playwright/mcp@latest >/dev/null 2>&1; then
      ok "Playwright MCP added (user scope)"
    else
      warn "Could not add it. Run: claude mcp add --scope user playwright -- npx -y @playwright/mcp@latest"
    fi
  fi
else
  warn "Claude Code is not installed. Install it with:"
  warn "  curl -fsSL https://claude.ai/install.sh | bash"
  warn "then run ./jobs setup again to connect its browser tool."
fi
warn_api_key

# ---------------------------------------------------------------------------
step "7/7 Health check"
if ( cd "$ENGINE_DIR" && node validate-portals.mjs >/dev/null 2>&1 ); then
  ok "my-data/portals.yml is valid"
else
  warn "my-data/portals.yml has problems. See: cd engine && node validate-portals.mjs"
fi
( cd "$ENGINE_DIR" && node doctor.mjs ) || true

cat <<EOF

${BOLD}Setup finished.${RESET}
Next:
  1. Put your CV PDFs in  my-data/documents/   (see the README there)
  2. Start Claude:        ./jobs start
  3. Paste the prompt from docs/FIRST-RUN.md into Claude.

The health check above lists cv.md and profile.yml as missing until step 3 is done.
EOF
