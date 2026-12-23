// Run: node --test scripts/europe/tests
// Uses the shipped starter/config/europe.yml, so it never depends on your private my-data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.EUROPE_YML = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'starter', 'config', 'europe.yml');
const { loadEurope, parseSelection, isGermanyOnly } = await import('../lib.mjs');
const { detectPermit, detectLanguages, detectWorkplace, detectYears, postingLanguage } = await import('../signals.mjs');
const { parseEcbXml, describeSalary, inferPeriod, annualise, toEur } = await import('../fx.mjs');
const { buildGeo, detectGeo, linkType, dedupKey, parseCompCell, computeMatch, parsePipeline } = await import('../enrich.mjs');
const { buildPortals } = await import('../build-portals.mjs');
const { parseSourceTable, parseSweep, computeCoverage } = await import('../coverage.mjs');
const { fetchBoardJd } = await import('../board-jd.mjs');
const { rankRows } = await import('../digest-section.mjs');
const eu = loadEurope();

test('selection: no flag is Germany only; typos are errors', () => {
  assert.deepEqual(parseSelection([], eu), ['DE']);
  assert.ok(isGermanyOnly(parseSelection(['--countries', 'de'], eu)));
  assert.deepEqual(parseSelection(['--countries', 'NL,se'], eu), ['NL', 'SE']);
  assert.throws(() => parseSelection(['--countries', 'XX'], eu), /unknown country/);
  assert.throws(() => parseSelection(['--europe', '--countries', 'NL'], eu), /either/);
  const all = parseSelection(['--europe'], eu);
  assert.ok(all.includes('DE') && all.includes('PL') && !all.includes('GB'));
});

test('permit signals: stated yes / stated no / unstated is never "no"', () => {
  assert.equal(detectPermit('We offer visa sponsorship and a relocation package.').sponsorship, 'offers');
  assert.equal(detectPermit('We offer visa sponsorship and a relocation package.').relocation, 'yes');
  assert.equal(detectPermit('Unfortunately we are unable to sponsor visas.').sponsorship, 'no');
  assert.equal(detectPermit('Applicants must hold a valid EU work permit.').sponsorship, 'no');
  assert.equal(detectPermit('Keine Visa-Sponsoring möglich. Arbeitserlaubnis erforderlich.').sponsorship, 'no');
  const none = detectPermit('Join our friendly team in a modern office with free coffee.');
  assert.deepEqual([none.sponsorship, none.relocation, none.eu_auth, none.residency], ['unstated', 'unstated', 'unstated', 'unstated']);
  assert.equal(detectPermit('No relocation support is offered.').relocation, 'unstated');
  assert.equal(detectPermit('EU citizens only.').eu_auth, 'required');
  assert.match(detectPermit('You must be based in the Netherlands.').residency, /netherlands/);
});

test('languages: each clause is judged alone', () => {
  const l = Object.fromEntries(detectLanguages('Fluent German required. Dutch is a plus. French not required. Swedish').map((x) => [x.lang, x.level]));
  assert.deepEqual(l, { de: 'required', nl: 'plus', fr: 'not_required', sv: 'mentioned' });
  assert.equal(detectLanguages('Vloeiend Nederlands vereist')[0].level, 'required');
  assert.equal(detectLanguages('Gute Deutschkenntnisse von Vorteil')[0].level, 'plus');
  assert.deepEqual(detectLanguages('We build payment APIs in TypeScript.'), []);
});

test('work mode and remote scope', () => {
  assert.deepEqual(detectWorkplace({ location: 'Remote, Europe', title: 'Backend' }), { workplace: 'remote', workplace_from: 'listing', remote_scope: 'eu-wide' });
  assert.equal(detectWorkplace({ location: 'Amsterdam', title: 'Engineer (Hybrid)' }).workplace, 'hybrid');
  assert.equal(detectWorkplace({ location: 'Remote - Worldwide', title: 'x' }).remote_scope, 'worldwide');
  assert.equal(detectWorkplace({ location: 'Berlin', title: 'x' }).workplace, 'unknown');
  assert.equal(detectYears('You bring 3+ years of experience with Node.js'), 3);
  assert.equal(detectYears('A friendly team'), null);
});

test('ECB parsing, currency and period maths', () => {
  const xml = "<Cube><Cube time='2026-12-15'><Cube currency='USD' rate='1.2'/><Cube currency='CHF' rate='0.9'/><Cube currency='SEK' rate='11'/></Cube></Cube>";
  const { date, rates } = parseEcbXml(xml);
  assert.equal(date, '2026-12-15');
  assert.equal(rates.EUR, 1);
  assert.equal(Math.round(toEur(90_000, 'CHF', rates)), 100_000);
  assert.equal(toEur(1, 'XXX', rates), null);
  assert.equal(inferPeriod(60, null).period, 'hourly');
  assert.equal(inferPeriod(5_000, null).period, 'monthly');
  assert.equal(inferPeriod(80_000, null).period, 'annual');
  assert.deepEqual(inferPeriod(5_000, 'annual'), { period: 'annual', how: 'stated' });
  assert.equal(annualise(5_000, 'monthly'), 60_000);
  assert.equal(annualise(50, 'hourly', { hoursPerYear: 1800 }), 90_000);
  const d = describeSalary({ min: 90_000, max: 99_000, currency: 'CHF', rates });
  assert.match(d.display, /^CHF 90,000-99,000 \/yr \(period inferred\) ≈ €100,000-110,000 \/yr$/);
  assert.equal(d.eurMid, 105_000);
  assert.equal(describeSalary({ min: 55_000, max: 55_000, currency: 'EUR', rates }).display, 'EUR 55,000 /yr (period inferred)');
  assert.equal(describeSalary({}).display, '');
  const noRate = describeSalary({ min: 100, max: 100, currency: 'ABC', rates });
  assert.ok(!/≈/.test(noRate.display));
});

test('country and city detection', () => {
  const geo = buildGeo(eu);
  const g = (loc) => detectGeo(loc, geo, eu);
  assert.deepEqual(g('Zürich, Switzerland'), { countries: ['CH'], city: 'Zürich' });
  assert.deepEqual(g('Göteborg'), { countries: ['SE'], city: 'Göteborg' });
  assert.deepEqual(g('Kraków, Poland').countries, ['PL']);
  assert.deepEqual(g('Praha').countries, ['CZ']);
  assert.deepEqual(g('Paris, FR').countries, ['FR']);
  assert.deepEqual(g('Remote - Europe').countries, []);
  assert.deepEqual(g('Amsterdam · Netherlands · Berlin · Germany').countries, ['NL', 'DE']);
  assert.deepEqual(g('Schutterwald; Baden').countries, [], 'Baden is not Switzerland');
});

test('link types prefer the employer', () => {
  assert.equal(linkType('https://job-boards.greenhouse.io/adyen/jobs/1'), 'employer-ats');
  assert.equal(linkType('https://www.linkedin.com/jobs/view/1'), 'aggregator');
  assert.equal(linkType('https://justjoin.it/job-offer/x'), 'board');
  assert.equal(linkType('https://careers.mollie.com/job/1', 'Mollie'), 'employer-site');
});

test('duplicates: gender markers, legal suffixes and case do not matter; different cities do', () => {
  const a = dedupKey({ company: 'Acme GmbH', title: 'Backend Engineer (m/w/d)', city: 'Berlin' });
  const b = dedupKey({ company: 'ACME', title: 'backend engineer (f/m/d)', city: 'berlin' });
  const c = dedupKey({ company: 'Acme', title: 'Backend Engineer', city: 'Hamburg' });
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('pipeline rows and salary cells', () => {
  const rows = parsePipeline('- [ ] https://x.test/1 | Acme | Backend | Paris, France | 55000-65000 EUR | posted: 2026-12-01\n- [x] https://x.test/2 | Done | Old\n- [ ] local:jds/a.md | Local | X');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].company, rows[0].location, rows[0].comp, rows[0].posted], ['Acme', 'Paris, France', '55000-65000 EUR', '2026-12-01']);
  assert.deepEqual(parseCompCell('55000-65000 EUR'), { min: 55000, max: 65000, currency: 'EUR' });
  assert.equal(parseCompCell('posted: 2026-12-01'), null);
});

test('match %: blockers cap it, unread descriptions cap it, unknown parts are left out', () => {
  assert.equal(computeMatch({ jdRead: true, title: 1, skills: 1, permit: 1 }).pct, 100);
  assert.equal(computeMatch({ jdRead: false, title: 1, domain: 1 }).pct, 80);
  assert.equal(computeMatch({ jdRead: true, title: 1, permit: 0.05, blocker: true }).pct, 25);
  assert.equal(computeMatch({ jdRead: true }).pct, null);
});

const base = { title_filter: { positive: ['Backend', 'Werkstudent + Software', 'Masterarbeit + Software'], negative: [] }, location_filter: { always_allow: ['Berlin'], allow: ['Germany', 'Remote', 'Berlin'], block: ['United States', 'Netherlands', 'Sweden', 'Germany'] },
  job_boards: [{ name: 'Arbeitsagentur', provider: 'arbeitsagentur', enabled: true }, { name: 'Apify LinkedIn', provider: 'apify', enabled: true }, { name: 'Arbeitnow', provider: 'arbeitnow', enabled: true }],
  tracked_companies: [{ name: 'N26', careers_url: 'https://x/n26' }], max_posting_age_days: 60 };

test('portals builder: a Netherlands run drops German-only parts and never adds Apify', () => {
  const { portals, meta } = buildPortals(base, eu, ['NL'], { NL: [{ name: 'Adyen', careers_url: 'https://x/adyen' }] });
  assert.ok(!portals.title_filter.positive.some((t) => /werkstudent|masterarbeit/i.test(t)));
  assert.ok(portals.title_filter.positive.includes('Softwareontwikkelaar'));
  assert.ok(portals.location_filter.allow.includes('Amsterdam'));
  assert.ok(!portals.location_filter.allow.includes('Berlin'));
  assert.deepEqual(portals.location_filter.always_allow.includes('Berlin'), false);
  assert.ok(!portals.location_filter.block.some((b) => /netherlands/i.test(b)), 'selected country is unblocked');
  assert.ok(portals.location_filter.block.includes('Germany'), 'unselected European country is blocked');
  assert.ok(portals.location_filter.block.includes('Sweden'));
  assert.ok(portals.job_boards.every((b) => b.provider !== 'apify' && b.provider !== 'arbeitsagentur'));
  assert.ok(portals.job_boards.some((b) => b.name === '[NL] WTTJ NL'));
  assert.deepEqual(portals.tracked_companies.map((c) => c.name), ['Adyen'], 'German target companies are not scanned for a Dutch run');
  assert.equal(portals.max_posting_age_days, eu.settings.max_age_days);
  assert.equal(portals.location_filter.workplace_policy.remote_countries[0], 'Netherlands');
  assert.equal(meta.apify, 'off');
  assert.deepEqual(base.location_filter.always_allow, ['Berlin'], 'the base config object is not modified');
});

test('portals builder: Germany plus another country keeps the German parts', () => {
  const { portals } = buildPortals(base, eu, ['DE', 'SE'], {});
  assert.ok(portals.job_boards.some((b) => b.provider === 'arbeitsagentur'));
  assert.ok(portals.job_boards.some((b) => b.provider === 'apify'), 'kept exactly as the base file has it');
  assert.ok(portals.title_filter.positive.includes('Werkstudent + Software'));
  assert.equal(portals.job_boards.filter((b) => b.provider === 'arbeitnow').length, 1, 'no duplicate shared board');
  assert.ok(portals.tracked_companies.some((c) => c.name === 'N26'));
});

const tableText = `Per source (each row: fetched = ...)
  Source                  fetched  source   title location     age   other    seen     new
  [SE] Platsbanken            885       0     602       57      49       0       6     171
  [SE] WTTJ SE                  5       0       4        0       1       0       0       0
  [CH] joinup.ch ✗              0       0       0        0       0       0       0       0
  (tracked companies)       15736       0   15263      329      82       0      33      29
  Total                     16621       0   15865      386     131       0      39     200
  other = tier, ...
`;
test('coverage: parses the scan table and never calls a country complete', () => {
  const t = parseSourceTable(tableText);
  assert.deepEqual(t.map((r) => [r.name, r.fetched, r.new, r.failed]), [['[SE] Platsbanken', 885, 171, false], ['[SE] WTTJ SE', 5, 0, false], ['[CH] joinup.ch', 0, 0, true], ['(tracked companies)', 15736, 29, false]]);
  assert.deepEqual(parseSweep('Companies scanned:  1200 of 15862 (capped)\nUnreachable boards: 505'), { scanned: 1200, total: 15862, unreachable: 505 });
  const idx = (n, src, c = 'SE') => Array.from({ length: n }, () => ({ countries: c, source: src, link_type: 'board' }));
  const run = (selection, indexRows, rows = t) => computeCoverage({ eu, base: {}, companies: { SE: Array(6).fill({}), NL: [] }, tableRows: rows, sweep: null, indexRows, selection, apifyOn: false });
  const se = run(['SE'], [...idx(40, 'platsbanken-api'), ...idx(5, 'arbeitnow-api'), ...idx(5, 'wttj-api')])[0];
  assert.equal(se.tier, 'good');
  assert.ok(se.gaps.some((g) => /Apify is off/.test(g)), 'the missing LinkedIn/Indeed coverage is always stated');
  assert.equal(run(['NL'], [])[0].tier, 'not-run', 'a country that was not scanned is not shown as searched');
  assert.equal(run(['IT'], [...idx(2, 'wttj-api', 'IT')], [{ name: '[IT] WTTJ IT', failed: false, fetched: 36, new: 1 }])[0].tier, 'limited');
});

test('board descriptions: Platsbanken apply link is kept; unknown hosts and failures give null', async () => {
  const fake = async (url) => ({ ok: true, json: async () => (String(url).includes('jobtechdev') ? { headline: 'Utvecklare', description: { text: 'Node.js och TypeScript' }, application_details: { url: 'www.firma.se/jobb' } } : null) });
  const r = await fetchBoardJd('https://arbetsformedlingen.se/platsbanken/annonser/123', fake);
  assert.equal(r.applyUrl, 'https://www.firma.se/jobb');
  assert.match(r.text, /Node\.js/);
  assert.equal(await fetchBoardJd('https://example.com/job/1', fake), null);
  assert.equal(await fetchBoardJd('https://justjoin.it/job-offer/x', fake), null);
  assert.equal(await fetchBoardJd('https://arbetsformedlingen.se/platsbanken/annonser/9', async () => { throw new Error('offline'); }), null);
});

test('ranking: blocked last, then match with freshness and employer links as tie-breakers', () => {
  const rows = [
    { match_pct: '90', flags: 'blocker:no-sponsorship', link_type: 'employer-ats', age_days: '1' },
    { match_pct: '70', flags: '', link_type: 'board', age_days: '1' },
    { match_pct: '70', flags: '', link_type: 'employer-ats', age_days: '20' },
    { match_pct: '85', flags: '', link_type: 'aggregator', age_days: '40' },
  ];
  const order = rankRows(rows).map((r) => `${r.match_pct}/${r.link_type}/${r.age_days}`);
  assert.deepEqual(order, ['70/board/1', '70/employer-ats/20', '85/aggregator/40', '90/employer-ats/1']);
});

test('Tecnoempleo parser: reads company, city and remote from the RSS feed (fake fetch)', async () => {
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const here = fileURLToPath(new URL('.', import.meta.url));
  const script = new URL('../../../my-data/local/europe-tecnoempleo.mjs', import.meta.url).pathname;
  const out = execFileSync('node', ['--import', `${here}fixtures/fake-fetch-tecnoempleo.mjs`, script], { encoding: 'utf8' });
  const { jobs } = JSON.parse(out);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].company, 'Acme SL');
  assert.match(jobs[0].location, /Madrid, Spain, Remote/);
  assert.equal(jobs[1].location, 'Barcelona, Spain');
  assert.ok(jobs[0].posted_at);
});
