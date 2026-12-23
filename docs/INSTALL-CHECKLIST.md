# Install checklist

One page. Tick each box in order. Details and exact commands are in
[SETUP-MAC.md](SETUP-MAC.md). Allow 60–90 minutes from a blank Mac.

Faster: install Claude Code, clone the repo, run `claude` inside it and say
"set me up". Claude does section 1 and 2 and asks you for what only you can
give (see the shortcut at the top of SETUP-MAC.md).

## 0. Before you start

- [ ] A Mac (Linux also works). Keep the project in `~/code`, **not** Documents, Desktop or Downloads.
- [ ] Your Mac password (installers ask for it).
- [ ] A **GitHub** account.
- [ ] A **Claude Pro or Max** plan. Without it the tool only runs the free scan.
- [ ] Google Chrome installed.
- [ ] Your CVs as PDFs: master, working-student, full-time.
- [ ] Your diplomas, enrolment certificate and references (many German forms ask for them).
- [ ] An **Apify** account (recommended). It is the main source for LinkedIn, StepStone, Indeed and Google Jobs; without it you only get the free sources (company career pages). It runs on credit: the free plan gives about $5 a month and is easy to use up with daily scans, so check your balance in the Apify console. Set it up in [FIRST-RUN.md](FIRST-RUN.md) prompt 3.

## 1. Install the tools

- [ ] Homebrew: `brew --version` works.
- [ ] Git and GitHub CLI: `brew install git gh`
- [ ] Git identity set: `git config --global user.name "Your Name"` and your GitHub private `@users.noreply.github.com` email.
- [ ] Logged in to GitHub: `gh auth login`, then `gh auth status` shows your account.
- [ ] VS Code (optional): `brew install --cask visual-studio-code`
- [ ] nvm, then Node 24: `nvm install 24`. The project pins its own version in `.nvmrc`.
- [ ] Claude Code: `curl -fsSL https://claude.ai/install.sh | bash`, then run `claude` and log in with your Claude account.
- [ ] `echo $ANTHROPIC_API_KEY` prints an empty line. If it prints a key, remove it from `~/.zshrc`, or Claude bills the key instead of your plan.

## 2. Get the project

- [ ] `gh repo clone khanshazaib380/job-search-agent ~/code/job-search-agent` (public repo: no invite needed)
- [ ] `cd ~/code/job-search-agent`
- [ ] `./jobs setup` finished. Answer **Y** when it asks about Claude's browser tool.
- [ ] `./jobs doctor` ends with "All checks passed".

## 3. Make it yours

- [ ] Copy your three CV PDFs into `my-data/documents/`.
- [ ] `./jobs start`, then follow [FIRST-RUN.md](FIRST-RUN.md) prompt by prompt (type `/clear` between them).
- [ ] Review `my-data/modes/_custom.md`. Delete or rewrite anything that is not your situation: residence-permit rules, the two pipelines, citizenship and export-control rules, the German-level table, the "Boost" list.
- [ ] Review `my-data/answers.md`. Replace every `[EDIT ...]`. Every fact must be true for you.
- [ ] Review `my-data/portals.yml` and `my-data/targets.md` so the sources and companies match your field and country.
- [ ] Set your cities in `my-data/config/daily.conf` (`PRIORITY_CITIES`).

## 4. Turn on the routine

- [ ] `./jobs scan` fills the queue (free).
- [ ] `./jobs daily --dry-run` shows what would be evaluated (uses no Claude tokens).
- [ ] `./jobs schedule` runs the scan at 07:30 on weekdays. The Mac must be awake.
- [ ] Optional: `./jobs daily-schedule` also runs the daily prep, which uses your Claude plan.
- [ ] `./jobs backup` creates your own private `job-search-data` repo. Add old snapshot folders to `my-data/.gitignore` first.

## 5. Optional: apply in your own Chrome

- [ ] Install the Claude in Chrome extension.
- [ ] Add the "Apply browser" rule to `my-data/modes/_custom.md` (see the README).
- [ ] Run `/chrome` at the start of each session.

## Rules that never change

- The agent never clicks Submit or sends messages. You do.
- Never put your CV, `.env` or API keys in the shared repo. They live in `my-data/`.
- Check every CV change against `cv.md`. Never accept a skill you do not have.

## If something fails

Run `./jobs doctor` and read the first line with ✗ or ⚠. The README's Troubleshooting table covers the common fixes.
