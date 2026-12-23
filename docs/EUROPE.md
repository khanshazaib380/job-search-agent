# Europe search

Germany stays as it is: `./jobs scan` with no flags reads `my-data/portals.yml` and nothing else.
Everything below is added on top and uses no Claude tokens.

## Commands

| Command | What it does |
| --- | --- |
| `./jobs scan --countries NL,SE` | One or more countries (codes in `my-data/config/europe.yml`). Remote roles count only when they say they are open to those countries. |
| `./jobs scan --europe` | Every country marked `default_europe` (the UK is off by default: `--countries GB`). |
| `./jobs scan --europe --sweep` | Also sweeps about 3,000 public company boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters) for postings from the last 14 days. About 10–20 minutes. `--sweep=full` reads every board and takes much longer. |
| `./jobs coverage [--countries NL,SE]` | How well each country was searched. Read this before trusting a count. |
| `./jobs sources` | Every source: tested status, API, cost, on/off. `./jobs sources disable "Net-Empregos"` switches one off (also `enable`, `--category`, `--status`, `--search`). |
| `./jobs daily --scan --countries NL,SE` | The same flags work on the daily run. |

## Running it every morning

```
./jobs schedule --europe          # 07:30 Mon–Fri: scan Germany + Europe (no Claude tokens)
./jobs daily-schedule 08:00       # 08:00 Mon–Fri: evaluate, tailor CVs (4.0+), drafts, digest
```

The daily run waits (up to 40 minutes) when the scan is still running. Read the result in `my-data/output/digest-latest.md`.
Turn the Europe scan off with `./jobs schedule off`, then `./jobs schedule` for Germany only.

## Private parsers (Spain, Norway)

`my-data/local/europe-tecnoempleo.mjs` (Spain RSS) and `my-data/local/europe-nav-norway.mjs` (Norway's NAV public feed, with a resumable cursor in `my-data/data/cache/nav-cursor.json`) are `local_parser` sources in `my-data/config/europe.yml`. Set `coverage_kind: national` or `country` on a parser so `./jobs coverage` counts it as a country source.

Student jobs (Werkstudent, HiWi, Masterarbeit) stay Germany-only: your student permit covers Germany, so those search terms are removed from every non-German run.

## What a run does

1. `scripts/europe/build-portals.mjs` builds a temporary scan config from `portals.yml` plus the selected country packs in `europe.yml`: local-language job titles, cities, country-specific boards, the company boards in `europe-companies.yml`. Your `portals.yml` is never changed. Apify entries are never added.
2. The engine's own scanner runs on that config (same title, location, age and duplicate filters as for Germany; postings older than 30 days are dropped).
3. `scripts/europe/enrich.mjs` adds, for every pending posting, and writes `my-data/data/europe-index.tsv`:
   country and city, work mode, remote scope (EU-wide, worldwide, country only, or not stated), salary as advertised plus an EUR estimate, sponsorship, relocation, EU work authorisation, residency, language requirements, years of experience, age, link type, duplicate marker and a match %.
4. `scripts/europe/coverage.mjs` writes `my-data/output/europe-coverage.md`.
5. The daily digest gets a ranked "Europe" section (only when postings outside Germany exist).

## Reading the results

- **Coverage tiers** describe which sources were searched, never how many jobs exist. Nothing is ever called complete.
  - 🟢 good: a national employment service (or two all-sector country boards with 50+ postings each; tech-only boards do not count), 5+ company boards, 3+ sources returned results.
  - 🟡 partial: a country board with real depth, or two sources and at least five postings.
  - 🟠 limited: a sample, not the market.
  - 🔴 none returned, ⚪ not part of the last scan.
- **A low "new after your filters" number can be your own filters.** `portals.yml` excludes "Senior", Java, PHP and more, so many boards return hundreds of postings and keep a handful.
- **Salary.** The advertised figure is shown first. The EUR figure uses the European Central Bank's daily reference rate (free, cached 24 hours). If the posting does not state hourly, monthly or annual, the period is inferred from the size of the number and labelled "(period inferred)". Hourly figures use 1,800 hours a year. 13th and 14th salaries are not added.
- **Permit, relocation, language.** Read from the posting text only. "Not stated" means the text says nothing; it is never turned into "no". A posting whose description could not be read shows "not read". An explicit "no sponsorship" or "EU citizens only" outside Germany is a blocker: it drops to the bottom of the digest and is skipped before Claude evaluates it. Outside Germany you need sponsorship, so check each employer and the official site (`permit_url` in `europe.yml`) yourself.
- **Links.** `employer` = an employer career page or ATS (apply there). `via board` = the job board's page; for Platsbanken, JustJoin and NoFluffJobs the employer's own apply link is used when the board provides one. `aggregator` = LinkedIn, Indeed, StepStone and similar: treat as unconfirmed until you find the role on the employer's site.
- **Duplicates.** Same company, same title (gender markers and legal suffixes ignored), same city: one row survives, preferring the employer link, then the newest.
- **Order** in the digest: match % + freshness bonus (new +6, recent +3, old −10) + employer-link bonus (+5; aggregator −8). Blocked postings last.
- **Match %** blends title, skills and stack (when the description was read), experience, language, location and permit. Parts that cannot be known are left out, and it is capped at 80% when the description was not read. The 1–5 score from Claude's full evaluation is separate and unchanged.

## Adding a country, a board or companies

- Country: copy a block in `my-data/config/europe.yml` (cities, title terms, sources, company names).
- Company boards: put names in a country's `companies:` list, then `node scripts/europe/discover-companies.mjs --countries NL`. It probes the public ATS APIs, skips tiny boards that may belong to another company, and rewrites `europe-companies.yml`.
- Your own language levels and stack preferences: `candidate:` in `europe.yml`. Only add what is true.

## Not covered (be aware)

LinkedIn, Indeed, Glassdoor, StepStone and XING outside Germany (see [APIFY-EUROPE.md](APIFY-EUROPE.md)); employers that use only their own career site or a Workday or SuccessFactors portal not listed in `europe.yml`; country boards with no free public feed ([EUROPE-SOURCES.md](EUROPE-SOURCES.md)).
