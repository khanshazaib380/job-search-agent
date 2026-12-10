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
first. If you already have Git, Claude Code and this repo:

```bash
./jobs setup        # installs Node (via nvm), the engine and everything else
# copy your CV PDFs into my-data/documents/
./jobs start        # opens Claude; paste the prompts from docs/FIRST-RUN.md
```

Requirements: macOS (Linux works too), a Claude Pro or Max plan, a GitHub account.

## Everyday commands

| Command | What it does | Uses Claude tokens? |
| --- | --- | --- |
| `./jobs scan` | Searches every job source in `my-data/portals.yml` | No |
| `./jobs scan monthly` | Runs `my-data/portals-monthly.yml` (Google Jobs) | No (Apify credit) |
| `./jobs start` | Opens Claude Code with your data; then type `morning`, `prepare <company>`, `outreach` | Yes |
| `./jobs schedule` | Runs the scan Monday–Friday at 07:30 (`./jobs schedule off` to stop) | No |
| `./jobs tracker` | Prints your application tracker | No |
| `./jobs ui` | Opens the local web dashboard (optional, experimental) | No |
| `./jobs backup` | Saves `my-data/` to its own private GitHub repo | No |
| `./jobs update` | Shows or switches the engine version | No |
| `./jobs doctor` | Shows what is installed and what is missing | No |

The daily routine is in [docs/DAILY.md](docs/DAILY.md).

## What is in this repo, and what is not

```text
job-search-agent/            ← this repo (keep it PRIVATE)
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
private repository (`job-search-data`) and never includes `.env`.

## Giving someone else the setup

1. On GitHub: this repo → Settings → Collaborators → add their username.
2. They run `gh repo clone <your-username>/job-search-agent ~/code/job-search-agent`,
   then `./jobs setup` and the first-run prompts with their own CVs.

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
  and, if you enable it, Apify (job listings only, no personal data).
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
