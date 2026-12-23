# First run: set up your profile with Claude

Do this once, after `./jobs setup` has finished.

**Before you start**

1. Copy your CV files into `my-data/documents/` (master, working-student and
   full-time versions; see the README in that folder).
2. Open the VS Code terminal in this repo and run `./jobs start`.
3. Paste the prompts below one at a time. Replace every `[...]` first.
   Type `/clear` between prompts so each one starts with a fresh, cheap context.

Claude asks before writing files. Read what it proposes, then say yes.

---

## Prompt 1 — your profile (about 15 minutes)

The facts and the three archetypes below are an example: an international
student in Germany with a backend profile. Replace them with your own
situation, or skip this prompt and ask Claude to "interview me and set up my
profile": the repo's `CLAUDE.md` makes it ask first, then follow the steps below.

```text
Set up my career-ops profile. First read modes/_custom.md (my house rules) and follow it in everything you do.

1. Run the intake on documents/ and build cv.md from my MASTER CV only. Keep every fact, number, title and date exactly as written. Do not add, improve or reword anything.
2. Create cv-versions/working-student.md and cv-versions/full-time.md from the other two CVs in documents/, in the same markdown shape as cv.md. List any fact in them that is not also in cv.md.
3. Run the onboarding for config/profile.yml. Use these facts and ask me for anything else:
   - I live in [CITY], Germany; timezone Europe/Berlin.
   - I am a Master's student at [UNIVERSITY] on a student residence permit (§16b AufenthG).
   - German: [none / A1 in progress]. English: [fluent / B2 / IELTS score].
   - Years of professional experience: [4].
   - Model tier: standard.
4. Create modes/_profile.md with three archetypes:
   - "Working student backend" (Pipeline A): Werkstudent, HiWi and internship backend roles. Base CV: cv-versions/working-student.md.
   - "Backend engineer" (Pipeline B): backend, software and platform engineer roles with Node.js and TypeScript. Base CV: cv-versions/full-time.md.
   - "Payments and mobility backend" (Pipeline B): payments/fintech and EV-charging/connected-vehicle backends. Base CV: cv-versions/full-time.md.
5. Ask me for every [EDIT] value in answers.md and fill them in.
6. Run node doctor.mjs and tell me what is still missing.
```

## Prompt 2 — companies you target (about 10 minutes)

Edit `my-data/targets.md` first (keep 25–40 companies). Then:

```text
Read targets.md. Run career-ops discover for those companies in preview mode and show me which careers boards it found. After I confirm, write them to portals.yml, then run node validate-portals.mjs.
```

## Prompt 3 — LinkedIn, StepStone, XING, Indeed and Google Jobs (optional, about 15 minutes)

First create a free account at https://apify.com (no payment card), copy your
API token from Settings > Integrations, and add this line to `my-data/.env`:

```text
APIFY_TOKEN=your-token-here
```

Then paste:

```text
I added APIFY_TOKEN to .env. My budget for Apify is $0: stay inside the free monthly credit.

1. Enable the apify plugin in config/plugins.yml.
2. Read the input fields and pricing of these two actors on apify.com:
   robertosan16/all-in-one-jobs-scraper and nextgenmedia/dach-jobs-aggregator.
   Pick the cheaper one that covers LinkedIn and StepStone in Germany (add XING and Indeed only if the cost still fits).
3. Add ONE tracked_companies entry to portals.yml with provider: apify for that actor: Germany, keywords for both of my pipelines, only jobs from the last 24 hours, at most 50 jobs per run, plus the field_map.
4. Create portals-monthly.yml: copy title_filter and location_filter from portals.yml and add only a Google Jobs entry (actor webdatalabs/google-jobs-intelligence, Germany, my keywords, at most 150 jobs).
5. Run node validate-portals.mjs, node validate-portals.mjs --file ../my-data/portals-monthly.yml and a dry run: node scan.mjs --dry-run --company "<the new entry's name>".
6. Tell me the expected monthly Apify cost for a weekday daily scan plus one monthly Google Jobs scan.
```

The monthly Google Jobs scan runs with `./jobs scan monthly`.

## Prompt 4 — your first real round

In a normal terminal (not inside Claude):

```bash
./jobs scan
```

Then `./jobs start` and:

```text
morning
```

Pick one job from the shortlist and say `prepare <company>`. Claude evaluates it,
tailors your CV, prepares the answers and shows you the changes. After your OK
it fills the form and stops before Submit. You click Submit, then tell Claude
"submitted" so it updates the tracker.

---

## Replies from employers

Without any extra setup: paste an employer's email into Claude ("I got this
reply from ...") or run `cd engine && node paste-reply.mjs`, then ask Claude to
run reply-watch. The engine also has an optional Gmail plugin
(`engine/docs/PLUGINS.md`); it needs a Google Cloud OAuth client, so leave it
for later.
