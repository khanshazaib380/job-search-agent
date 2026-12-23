# Guided setup (for Claude)

This file is for a person who just cloned this repo and says "set me up", "install this" or similar.

**Use this file only when the user asks to set up or install.** In every other session (job search, evaluations, daily runs, scripts) ignore it and follow `engine/AGENTS.md`; do not run anything from it. When the user does ask: run `./jobs doctor` first. If `my-data/cv.md` and `my-data/config/profile.yml` already exist and the health check passes, setup is finished: say so and stop.

Otherwise do the steps below in order. Say in one line what each step does before you run it. After each step, run its check; do not go on until it passes. The full human version is `docs/SETUP-MAC.md`.

## Who does what

- **You (Claude) run:** every check, `brew install`, `nvm`, `./jobs setup`, `./jobs doctor`, file edits in `my-data/`.
- **The user must run, with `! <command>` in the prompt:** `gh auth login` (browser login) and the Homebrew installer (asks for the Mac password). Never type or store a password.
- **The user must do themselves:** have a Claude Pro/Max plan and a GitHub account, copy CV PDFs into `my-data/documents/`, answer questions about their own situation.

## Steps

1. **System and folder.** `uname` (macOS is the tested system; Linux works). `pwd` must be outside Documents, Desktop, Downloads and iCloud (macOS blocks scheduled jobs there). If it is inside one, tell the user to `mkdir -p ~/code`, move the folder there and restart Claude from the new path.
2. **Tools.** `command -v brew git gh node nvm claude` (`nvm` is a shell function: check `[ -s ~/.nvm/nvm.sh ]`). Install what is missing:
   - Homebrew: the installer in `docs/SETUP-MAC.md` step 1 (user runs it with `!`, then adds brew to PATH as that doc says).
   - `brew install git gh`
   - Node and nvm: `./jobs setup` installs both (step 5 below). Do not install Node by hand.
   - Claude Code is already running. Skip.
   - VS Code and Google Chrome are optional. Do not install them unless asked.
3. **Git identity.** Run `git config --global user.name` and `user.email`. If empty, ask the user for their name and their GitHub private address (`ID+username@users.noreply.github.com`, from github.com > Settings > Emails). Do not invent one.
4. **GitHub login.** `gh auth status`. If not logged in, ask the user to run `! gh auth login` (GitHub.com, HTTPS, Yes, browser). Needed only for `./jobs backup`; do not block on it.
5. **API key check.** `[ -z "$ANTHROPIC_API_KEY" ] && echo clear || echo SET`. Never print the key. If it is set, tell the user to remove it from `~/.zshrc`, otherwise Claude bills that key instead of their plan.
6. **Run setup.** `./jobs setup --yes` (a few minutes; use a long timeout or run it in the background). It installs nvm and Node from `.nvmrc`, downloads the pinned career-ops engine, applies `engine-patches/`, installs packages and the PDF browser, creates `my-data/` from `starter/`, and adds the Playwright MCP. If it fails, read the first line with a failure mark and the Troubleshooting table in `README.md`.
7. **Verify.** `./jobs doctor`. At this point only `cv.md`, `config/profile.yml` and `modes/_profile.md` may be missing. Anything else: fix it first.
8. **CV files.** Ask the user to copy their CV PDF or PDFs into `my-data/documents/` (one is enough; a master plus role-specific versions is better). Wait until `ls my-data/documents` shows them.
9. **Interview, then personalise.** `docs/FIRST-RUN.md` prompt 1 contains an example profile (an international student in Germany). Do not paste it as is. Ask the user, a few questions at a time: country and city; work-permit or visa status (if any); languages and levels; years of experience; target roles and seniority; job types wanted (full-time, part-time, student, contract); salary expectations. Then follow the steps of prompt 1 with their answers.
10. **House rules.** `my-data/modes/_custom.md` was copied from a starter written for Germany and a student residence permit. Go through it with the user and remove or rewrite every section that does not apply to them (residence labels, Blue Card salary, German-language table, the two pipelines, the Boost list). Show the diff and ask before saving.
11. **Standard answers and sources.** Fill every `[EDIT]` in `my-data/answers.md` by asking the user; never guess a fact. Adapt `my-data/portals.yml` and `my-data/targets.md` (prompt 2) to their field and country. Apify (prompt 3) is optional; mention it, do not push it.
12. **First scan.** `./jobs scan` (free), then `./jobs daily --dry-run` (no tokens). Tell the user the next commands: `./jobs start`, then `morning` or `prepare <company>`. `./jobs schedule` and `./jobs backup` are optional.

## Rules that never change

- Never invent or improve a fact in the user's CV. Every claim comes from their documents or their words.
- Never submit an application or send a message. The user presses Submit.
- Never commit `my-data/`, `engine/`, `.env` or any API key. Both folders are gitignored.
- Never edit files in `engine/`: setup refuses to update the engine if it has local edits. Personal rules go in `my-data/modes/_custom.md`.
- Never run a command outside this folder that changes the user's system without saying so first.
