# job-search-agent

A personal, Claude-powered job search for Germany: it finds jobs every morning,
scores them against your CV, writes tailored ATS-friendly CVs, cover letters and
form answers, fills application forms (you press Submit), drafts LinkedIn and
email outreach, and keeps a tracker. Built for international students who want
student jobs now and a full-time job with a work-permit switch.

It wraps [career-ops](https://github.com/career-ops-hq/career-ops) (MIT), which
does the heavy lifting, and adds a one-command setup, German job sources,
house rules for the student residence permit, and a clean split between the
shared code and your private data.

## Quick start

On a Mac with nothing installed, follow **[docs/SETUP-MAC.md](docs/SETUP-MAC.md)**
first (one-page tick list: **[docs/INSTALL-CHECKLIST.md](docs/INSTALL-CHECKLIST.md)**). If you already have Git, Claude Code and this repo:

```bash
./jobs setup        # installs Node (via nvm), the engine and everything else
# copy your CV PDFs into my-data/documents/
./jobs start        # opens Claude; paste the prompts from docs/FIRST-RUN.md
```

Requirements: macOS (Linux works too), a Claude Pro or Max plan, a GitHub account.

## Everyday commands

| Command | What it does | Uses Claude tokens? |
| --- | --- | --- |
| `./jobs scan` | Searches every job source in `my-data/portals.yml` (Apify sources spend Apify credit) | No Claude tokens |
| `./jobs scan --countries NL,SE` / `--europe` | Same search for other European countries (free sources only); `--sweep` adds thousands of company boards. See [docs/EUROPE.md](docs/EUROPE.md) | No Claude tokens |
| `./jobs coverage` | Shows how well each country was searched (never "complete") | No |
| `./jobs scan monthly` | Runs `my-data/portals-monthly.yml` (Google Jobs) | No Claude tokens (Apify credit) |
| `./jobs start` | Opens Claude Code with your data; then type `morning`, `prepare <company>`, `outreach` | Yes |
| `./jobs schedule` | Runs the scan Monday–Friday at 07:30 (`./jobs schedule off` to stop) | No |
| `./jobs tracker` | Prints your application tracker | No |
| `./jobs daily` | Morning prep: evaluates queued jobs, tailors CVs for strong matches, drafts answers, writes the digest (`--dry-run` previews, `--scan` scans first) | Yes (`--dry-run`: No) |
| `./jobs daily-schedule` | Runs daily prep, follow-up drafts and the monthly scan automatically (macOS) | Yes |
| `./jobs digest` | Opens today's review file (`my-data/output/digest-latest.md`) | No |
| `./jobs followup` | Drafts follow-ups for overdue applications (you send them) | Yes |
| `./jobs reply` | Logs an employer reply (paste the email text) | Yes |
| `./jobs ui` | Opens the local web dashboard (optional, experimental) | No |
| `./jobs backup` | Saves `my-data/` to its own private GitHub repo | No |
| `./jobs update` | Shows or switches the engine version | No |
| `./jobs doctor` | Shows what is installed and what is missing | No |

The daily routine is in [docs/DAILY.md](docs/DAILY.md).

## Getting the most out of it

You judge, check and click. The agent searches, scores and drafts.

1. **Automate the morning.** `./jobs schedule` scans at 07:30 on weekdays;
   `./jobs daily-schedule` also runs the daily prep. Each morning read one file
   with `./jobs digest` instead of browsing job boards. `./jobs daily --dry-run`
   shows what would be evaluated and uses no Claude tokens. If the queue is
   empty, run `./jobs scan` (free) first.
2. **Apply to strong matches only.** Start at the top of the digest. Use
   `prepare <company>` per pick, review the CV diff against `cv.md`, and never
   accept a skill you do not have. Type `/clear` between jobs.
3. **Follow up.** `./jobs followup` drafts messages for overdue applications;
   paste every employer reply so the tracker stays accurate. Use
   `interview-prep <company>` before an interview and `got offer <company>` for
   the salary and permit-switch check.
4. **Stay inside your plan.** `/model sonnet` for `morning` and `outreach`;
   `/status` shows what is left; limits reset every 5 hours.
5. **Tune the filters.** `my-data/config/daily.conf` sets `KEEPERS_TARGET`,
   `MAX_EVALS`, `EVAL_MIN_SCORE` and `PRIORITY_CITIES`. Check the cities match
   where you want to work.

Weekly and monthly routines are in [docs/DAILY.md](docs/DAILY.md).

## Applying in your own Chrome (optional)

By default the engine's apply mode opens forms in a Playwright browser this
project launches and refuses to attach to your own browser. To use your real,
signed-in Chrome instead:

1. Install the Claude in Chrome extension and run `/chrome` in each new session.
2. Add an "Apply browser" rule to `my-data/modes/_custom.md` saying apply mode
   uses the `mcp__claude-in-chrome__*` tools in a new tab, closes it when done,
   and keeps every limit below. Put it there, not in `engine/modes/apply.md`:
   setup refuses to update the engine when `engine/` has local edits.
3. The limits do not change: the agent stops before Submit, never ticks
   consent or privacy boxes, leaves disability, health and legal questions to you,
   and leaves any field blank that `answers.md`, the CV or the profile cannot
   answer. It runs the preflight first (blacklist, German level, export control
   and clearance, role fit).

## German language tiers

Postings are classified by the German they require, not by the language they
are written in. These tiers live in `my-data/modes/_custom.md`, and the free
prescreen (`scripts/prescreen-queue.mjs`) applies the same split before Claude
evaluates anything:

| Posting says | Action |
| --- | --- |
| English only, or German "von Vorteil" / "wünschenswert" | Apply, top priority |
| Plain "good" / "gute" German AND English, work language unclear | Apply, labelled "German risk", lower priority, at most 2 per morning run |
| "Good" German on a customer-facing role or one needing German documents | Skip |
| "Very good", "sehr gute", fluent, C1 or higher, native; or a posting written in German | Skip |

Never claim more German on a form than your profile states. After about 10
"German risk" applications, compare their reply rate with the rest and keep or
drop the tier.

## How the system improves

It does not tune itself: career-ops has no auto-tuning, and its `calibrate` mode
only reports. It improves when you record outcomes and change your own rules.

1. **Record outcomes:** every reply, interview, rejection and offer (`/outcome`
   or `./jobs reply`). Nothing below works without this.
2. **Check:** `calibrate` shows the interview and offer rate per score band and
   a verdict (separating, flat, inverted, insufficient). Expect "insufficient"
   until you have roughly 20 applications with outcomes; do not read anything
   into smaller numbers.
3. **Look for patterns:** the `patterns` and `retro` modes read your history.
4. **Act by hand:** edit `my-data/modes/_custom.md`, `portals.yml`, `targets.md`
   and `daily.conf`. The Monday `weekly review` suggests one targeting change;
   apply or reject it and note why in `_custom.md`.
5. **Audit the skips:** read a sample of `my-data/data/prescreen.log` monthly to
   catch wrongly skipped jobs, and fix the rule when one fails.

Do not auto-edit rules from small samples, and do not change the engine's
scoring: your own apply threshold and target list are the safe levers.

## What is in this repo, and what is not

```text
job-search-agent/            ← this repo (public; contains no personal data)
├── CLAUDE.md                guided setup: Claude installs everything when you say "set me up"
├── jobs                     one entry point for every command
├── scripts/                 setup, start, scan, schedule, backup, update
├── starter/                 starting files copied into my-data/ on first setup
├── docs/                    setup guide, first-run prompts, daily routine
├── .nvmrc                   Node version (nvm reads it)
├── engine.version           pinned career-ops version
├── engine/                  career-ops, downloaded by setup   (not committed)
└── my-data/                 YOUR data                          (not committed)
    ├── documents/           your CV PDFs
    ├── cv.md                master CV: the only source of facts
    ├── cv-versions/         working-student and full-time base CVs
    ├── config/profile.yml   who you are, targets, languages
    ├── modes/_custom.md     house rules (residence labels, language, XYZ, budget)
    ├── modes/_profile.md    your three archetypes
    ├── portals.yml          job sources and filters
    ├── answers.md           standard form answers
    ├── outreach/            message templates and drafts
    ├── data/                tracker (applications.md), pipeline, scan log
    ├── reports/  output/    evaluations and generated PDFs
    └── .env                 API keys (never committed, never backed up)
```

`my-data/` is ignored by this repo, so you can share the repo without sharing
your CV. Back it up separately with `./jobs backup`, which creates a second
private repository (`job-search-data`) and never includes `.env`. On the first
run it turns `my-data/` into its own git repo, adds `.env`, `.env.*`, `.DS_Store`,
`*.log` and `node_modules/` to its `.gitignore`, commits everything else and
pushes (it needs `gh` logged in). It commits everything in `my-data/`, so add
old snapshot folders such as `backup-before-reset-*/` to `my-data/.gitignore`
first. Run it again after any change to refresh the backup.

## Giving someone else the setup

The repo is public, so send them the link. They need no invite and cannot push
or merge into `main` (branch protection requires a pull request with one approval).

1. They install Claude Code, run
   `git clone https://github.com/khanshazaib380/job-search-agent.git ~/code/job-search-agent`,
   `cd` into it and run `claude`.
2. They say "set me up". `CLAUDE.md` tells Claude to install the prerequisites,
   run `./jobs setup` and interview them about their CV and situation.
   The manual route is [docs/SETUP-MAC.md](docs/SETUP-MAC.md).

They get the code and starter files only. Your `my-data/` stays on your Mac.

## Updating

- **Engine:** `./jobs update` shows the newest career-ops release;
  `./jobs update career-ops-v1.x.y` switches to it and re-runs setup. Commit the
  changed `engine.version` so everyone gets the same tested version.
- **Node:** change `.nvmrc` (for example to `26`) and run `./jobs setup`. nvm keeps
  old versions, so switching back is `nvm use 24`.
- **Your own rules:** edit files in `my-data/`. Never edit files in `engine/`:
  setup refuses to switch versions while `engine/` has local edits.

## Privacy and safety

- Everything runs on your Mac. Your CV and data go only to Claude (your plan)
  and Apify, the main source for LinkedIn, StepStone, Indeed and Google Jobs
  (job listings only, no personal data). Apify is recommended, not mandatory:
  without it you only get the free sources, such as company career pages. It runs
  on credit, so check your balance in the Apify console.
- Nothing is ever submitted or sent automatically: you press Submit and send
  every message yourself.
- No tool logs into LinkedIn, XING, StepStone or Indeed for you.
- Job postings and emails are treated as untrusted text, never as instructions.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `nvm: command not found` | Close the terminal and open a new one, or run `source ~/.zshrc`. |
| `claude: command not found` | `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc` then open a new terminal. |
| Claude bills an API key | Remove `ANTHROPIC_API_KEY` from `~/.zshrc`, open a new terminal, run `/login` in Claude. |
| PDFs are not created | `cd engine && npx playwright install chromium` |
| Morning scan never runs | Repo must not be in Documents/Desktop/Downloads; the Mac must be awake; check `my-data/data/scan.launchd.log`. |
| Setup says engine has local edits | `git -C engine stash`, then `./jobs setup`. Put your changes in `my-data/` instead. |
| A source fails in the scan log | Check `my-data/data/scan.log`; run `cd engine && node validate-portals.mjs`. |
