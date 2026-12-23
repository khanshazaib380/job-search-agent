# European sources: what is used, what is not, and why

**Full list with status, API, cost, automation rules and last test date for every source: `./jobs sources`** (data in `my-data/config/source-registry.yml`). Switch a wired source off or on with `./jobs sources disable "<name>"` / `enable`.

Added 2026-12-17 (tested the same day):

| Source | Result |
| --- | --- |
| Le Forem (BE, Wallonia open data) | Working, official open-data API, free, daily. Private parser `my-data/local/europe-forem-belgium.mjs` |
| Net-Empregos (PT) | Working: 783 programming postings read in the test scan, 90 new. Engine provider |
| 4dayweek.io | Working, thin (4 postings in the test) |
| IBM careers (per country) | Provider works; Germany/CH/ES/PL/FR/IT/AT entries on, NL/IE/SE/CZ/BE returned nothing |
| Snowflake, Canonical, HelloFresh, Celonis, N26 | Boards resolved by `discover-companies.mjs` (Ashby / Greenhouse) |
| Amazon, NVIDIA (Workday) | Provider works once, then the host answers with a bot challenge (429 / HTML). Entries are **off** in `europe.yml`; retest one at a time |
| EURES, Jooble, Glassdoor, Jobsora, Pracuj.pl, APEC, Cadremploi, Jobat, Moovijob, Remote Rocketship, Jobware | Refuse plain requests (403) or publish no third-party access. Not used |
| France Travail, InfoJobs (ES), Jooble | Official API with a **free key from you**: register, then they can be wired |
| Duunitori, Työmarkkinatori | `robots.txt` disallows crawling / the API. Not used |

Title filter: unchanged. Only your backend / software-engineer terms and each country's local-language equivalents are searched (`settings.extra_title_terms` in `europe.yml` is empty).

Checked 2026-12-16. "Probed" means a plain request from this machine; no login, no workaround.

## Used (free, public, no key)

| Source | Countries | How |
| --- | --- | --- |
| Platsbanken (Arbetsförmedlingen) | SE | Official JobTech API; detail API gives the description and the employer's own apply link |
| VDAB | BE (Flanders) | Public search API |
| Jobindex | DK | Public RSS twin of the search page (only ads placed on Jobindex) |
| Jobs.cz, Prace.cz | CZ | Public search pages |
| JustJoin.it, NoFluffJobs, Bulldogjob, SolidJobs | PL (NoFluffJobs also lists CZ and others) | Public APIs |
| ITJobs | PT | Public RSS |
| getManfred | ES | Public API |
| SwissDevJobs, Remotli | CH | Public RSS / API |
| DEVITjobs NL | NL | Public RSS (tech jobs only) |
| Welcome to the Jungle | FR, NL, BE, LU, IE, ES, IT, AT, CH, SE, DK, PL, CZ | Public Algolia index, filtered by office country. Deep for FR; thin for AT, CH, DK, SE, LU |
| Arbeitnow, Landing.jobs, The Hub, Himalayas, Remotive, Jobicy (Europe) | pan-European / remote | Public APIs and feeds |
| VC portfolio boards (Atomico, Speedinvest, Cherry, Earlybird, b2venture) | pan-European | Public Getro boards |
| Tecnoempleo | ES | Public RSS channel the site publishes for job alerts (newest ~80 IT jobs). Private parser `my-data/local/europe-tecnoempleo.mjs` |
| NAV arbeidsplassen | NO | Official public feed (`pam-stilling-feed.nav.no`, public token). Private parser `my-data/local/europe-nav-norway.mjs` keeps a cursor in `data/cache/nav-cursor.json`: the first runs walk the feed's history (several minutes each, resumable), later runs read only what is new |
| We Work Remotely, Working Nomads, RemoteOK | remote | Public RSS/JSON feeds; kept only when the posting says it is open to your countries |
| Company career boards | all | Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Personio, … through public JSON APIs. `discover-companies.mjs` resolved 86 boards from the names in `europe.yml`; `--sweep` reads thousands more |

## Evaluated and not integrated

| Source | Finding | Decision |
| --- | --- | --- |
| EURES (EU job portal) | No documented public job-search API found; the portal's own search is not published for third-party use | Not integrated. Revisit if EURES grants partner data access |
| Työmarkkinatori (FI) | `robots.txt` disallows `/api/` | Not used (respecting robots). Finland relies on The Hub and company boards |
| Adzuna, Jooble (aggregator APIs) | Need a free key; results link to the aggregator, not the employer; Adzuna's site answered 403 to a plain request | Not integrated: aggregator links would need employer confirmation for every row |
| Duunitori, Jobly (FI), karriere.at (AT), jobs.ch / jobup.ch (CH), IrishJobs / Jobs.ie (IE), InfoJobs (IT), Moovijob (LU), ICTJob (BE), finn.no (NO), Nationale Vacaturebank / Tweakers (NL, answer 403) | Checked 2026-12-16: no public job feed or API; only HTML search pages | Not scraped (terms and rate limits). Reachable only through Apify, which stays off |
| StepStone, XING, Glassdoor, Indeed, LinkedIn | No public API for job search | Not scraped. Only reachable through Apify ([APIFY-EUROPE.md](APIFY-EUROPE.md)), which stays off |
| joinup.ch | Answered HTTP 404 on 2026-12-16 | Disabled in `europe.yml` |

## Where coverage is weakest (and what would help)

| Country | Why | Cheapest improvement |
| --- | --- | --- |
| Netherlands | One tech RSS + WTTJ; no national board | More company names in `europe.yml`, `--sweep`; Apify LinkedIn if you accept the terms |
| Austria, Luxembourg, Ireland, Italy | No country board with a free feed | Company boards and `--sweep`; Workday boards need their coordinates added by hand |
| Norway, Finland | Only The Hub and company boards | NAV provider (Norway) |
| Switzerland, Denmark | Small boards plus WTTJ | Add company names; sweep |
| France | Strong via WTTJ (employer-hosted listings) | Add `modes/fr` market vocabulary if you apply there |
