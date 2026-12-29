# Apify for Europe: costs, limits and compliance

**Status: on for NL, AT, CH, SE, IE (decided 2026-12-29), inside the free $5.** A Europe scan adds one of these countries per day (the one searched longest ago), after the normal scan: LinkedIn only, at most 60 jobs posted in the last 7 days, English full-time queries, one Apify run a day, hard cap 1,400 Europe jobs a month. The step needs `my-data/local/addon-config.mjs`, a private file that is not in this repo; its settings are at the top of it; the query keywords are copied from the "Apify — LinkedIn (Berlin)" entry. `./jobs scan --no-addon` skips it. The same step runs treg's free searches. Delete `APIFY_COUNTRIES` entries there to switch countries off.

## Cost (from your own notes in `portals.yml`)

- $1 per 1,000 saved jobs on the free plan; jobs removed by the actor's keyword filters and duplicates are not charged. The free plan's $5 a month covers about 5,000 jobs.
- Germany today: LinkedIn only, 160 jobs a day, about 3,500 a month, about $3.50 of the $5.

| Plan | Jobs a day per country | Per country a month (22 weekdays) | 5 countries | 10 countries |
| --- | --- | --- | --- | --- |
| Light | 40 | about $0.90 | about $4.40 | about $8.80 |
| Same as Berlin | 80 | about $1.80 | about $8.80 | about $17.60 |

Germany plus any extra country already exceeds the free $5. Paid Apify plans change these numbers; check the current price page before enabling.

## Limits

- The actor you use reads public LinkedIn pages only (no login) and does not cover XING. Indeed, StepStone and Glassdoor were switched off in your config on 2026-12-14, so there is no evidence here of how well they work.
- A third-party actor can break or change price at any time. A run can time out (your notes: 300 s was too short; 900 s is set).
- Aggregator results include closed, filled and repeated postings. Every such row would be unconfirmed until the same role is found on the employer's site (the rule in the engine's `AGENTS.md`).
- Seniority and keyword filters run inside the actor; local-language titles need local keywords per country, or good postings are dropped before you see them.
- Direct application links are rarely provided; you would apply through the aggregator page or search the employer site.

## Compliance (not legal advice; I did not re-read current terms today)

- LinkedIn's, Indeed's, Glassdoor's and StepStone's terms generally prohibit automated access. Using a third-party scraper means you rely on that actor's operator and accept the platform-terms risk, including possible account or IP restrictions if you ever log in. Your house rule already forbids logging in to these sites; keep it.
- Job postings can contain personal data (recruiter names, emails). Under the GDPR that applies to what you store. `my-data/` is local and private; do not publish it.
- Check each platform's current terms yourself before enabling anything.

## Adding a country by hand

1. Pick countries and a daily item cap per country.
2. Copy the Berlin entry in `my-data/portals.yml` into `my-data/portals-monthly.yml` or a new file, change `countries`, `location` and the local-language `searchQueries`.
3. Run one country first, check cost in the Apify console, and compare the results with what the free sources already found before adding more.
