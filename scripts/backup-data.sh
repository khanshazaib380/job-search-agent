#!/usr/bin/env bash
# backup-data.sh — saves my-data/ (CVs, profile, tracker, reports, PDFs) to its
# OWN private GitHub repository, separate from this template repo.
#   ./jobs backup                     first time: creates "job-search-data" (private)
#   ./jobs backup my-other-name       first time, with another repo name
#   ./jobs backup                     afterwards: commits and pushes changes
# my-data/.env (your API keys) is never included.

# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

[ -d "$DATA_DIR" ] || die "my-data/ does not exist yet. Run ./jobs setup first."
cd "$DATA_DIR" || exit 1

if [ ! -d .git ]; then
  git init --quiet
  git symbolic-ref HEAD refs/heads/main
  ok "my-data/ is now its own git repository"
fi

# Things that must never leave this computer.
touch .gitignore
for pattern in ".env" ".env.*" ".DS_Store" "*.log" "node_modules/"; do
  grep -qxF "$pattern" .gitignore || printf '%s\n' "$pattern" >> .gitignore
done

git add -A
if git diff --cached --quiet; then
  ok "Nothing new to back up."
else
  git commit --quiet -m "Backup $(date '+%Y-%m-%d %H:%M')" || die "git commit failed (is git user.name set?)."
  ok "Changes committed."
fi

if git remote get-url origin >/dev/null 2>&1; then
  git push --quiet origin HEAD || die "Push failed. Check: gh auth status"
  ok "Pushed to $(git remote get-url origin)"
else
  command -v gh >/dev/null 2>&1 || die "GitHub CLI (gh) is missing: brew install gh"
  name="${1:-job-search-data}"
  gh repo create "$name" --private --source=. --remote=origin --push \
    || die "Could not create the private repo '$name'. Check: gh auth status"
  ok "Created PRIVATE repo '$name' and pushed your data."
fi
