#!/usr/bin/env node
// enrich.mjs — adds country, city, work mode, EUR salary, permit/language signals, freshness, link type,
// duplicate detection and a match % to every pending posting. Writes my-data/data/europe-index.tsv.
// Free: reads your own files; the only network calls are the ECB rate file and, for the newest postings,
// the employers' public ATS APIs through the engine's fetch-jd.mjs. No Claude tokens.
//
//   node scripts/europe/enrich.mjs                 enrich all pending postings (JD text for the newest 60)
//   node scripts/europe/enrich.mjs --fetch 120     read up to 120 job descriptions (default 60)
//   node scripts/europe/enrich.mjs --no-fetch      use only what is already cached
//   node scripts/europe/enrich.mjs --json          print the rows as JSON as well
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  ROOT, ENGINE, DATA, CACHE, INDEX_TSV, read, fold, loadEurope, loadYamlFile, loadYamlText, ensureDir,
} from './lib.mjs';
import { detectPermit, detectLanguages, detectWorkplace, detectYears, postingLanguage } from './signals.mjs';
import { loadRates, describeSalary, inferPeriod } from './fx.mjs';
import { fetchBoardJd } from './board-jd.mjs';

export const COLUMNS = [
  'url', 'apply_url', 'first_seen', 'posted_at', 'age_days', 'freshness', 'source', 'link_type', 'company', 'title',
  'country', 'countries', 'city', 'workplace', 'remote_scope', 'salary', 'salary_eur_annual', 'fx_date',
  'sponsorship', 'relocation', 'eu_auth', 'residency', 'languages', 'posting_language', 'years_req',
  'jd_read', 'match_pct', 'match_basis', 'match_reason', 'dup_of', 'flags',
];

// ---------- country / city ----------
export function buildGeo(eu) {
  const terms = []; // {fold, code, kind}
  for (const [code, p] of Object.entries(eu.countries)) {
    for (const t of [p.name, ...p.aliases]) terms.push({ f: fold(t), code, kind: 'country' });
    for (const c of p.cities) terms.push({ f: fold(c), code, kind: 'city', city: c });
  }
  terms.sort((a, b) => b.f.length - a.f.length);
  return terms;
}
const wordRe = (f) => new RegExp(`(?<![a-z0-9])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`);
const ISO2 = /(?:^|[,(·|/ -])\s*([A-Z]{2})\s*(?:$|[,)·|/])/;

/** @returns {{countries:string[], city:string}} countries in order of appearance; city = first known city. */
export function detectGeo(location, geo, eu) {
  const raw = String(location ?? '');
  const text = fold(raw);
  const hits = [];
  let city = '';
  for (const t of geo) {
    const m = wordRe(t.f).exec(text);
    if (!m) continue;
    hits.push({ code: t.code, at: m.index });
    if (t.kind === 'city' && !city) city = t.city;
  }
  const iso = ISO2.exec(raw);
  if (iso && eu.countries[iso[1]]) hits.push({ code: iso[1], at: raw.indexOf(iso[1]) });
  hits.sort((a, b) => a.at - b.at);
  const countries = [...new Set(hits.map((h) => h.code))];
  return { countries, city };
}

// A national board only lists its own country, so a bare city name still resolves.
const SOURCE_COUNTRY = { arbeitsagentur: 'DE', platsbanken: 'SE', vdab: 'BE', jobindex: 'DK', jobscz: 'CZ', pracecz: 'CZ', justjoin: 'PL', nofluffjobs: 'PL', bulldogjob: 'PL', solidjobs: 'PL', itjobs: 'PT', manfred: 'ES', joinup: 'CH', remotli: 'CH' };

// ---------- links ----------
const ATS_HOSTS = /(?:^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|personio\.(?:de|com)|teamtailor\.com|myworkdayjobs\.com|myworkdaysite\.com|join\.com|breezy\.hr|bamboohr\.com|softgarden\.io|successfactors\.(?:eu|com)|icims\.com|pinpointhq\.com|hibob\.com|rippling\.com|jobvite\.com|oraclecloud\.com|comeet\.com|eightfold\.ai|taleo\.net|avature\.net|homerun\.co|jazzhr\.com|applytojob\.com|careers-page\.com|dayforcehcm\.com|csod\.com|phenompeople\.com|beesite\.de)$/;
const AGGREGATOR_HOSTS = /(?:^|\.)(linkedin\.com|indeed\.com|glassdoor\.[a-z.]+|stepstone\.[a-z.]+|xing\.com|monster\.[a-z.]+|jooble\.org|adzuna\.[a-z.]+|talent\.com|jobrapido\.com|careerjet\.[a-z.]+|jobisjob\.[a-z.]+|ziprecruiter\.com|whatjobs\.com|jobtome\.com|neuvoo\.com|recruit\.net|builtin\.com)$/;
const PUBLIC_BOARDS = /(?:^|\.)(arbeitsagentur\.de|arbetsformedlingen\.se|vdab\.be|jobindex\.dk|jobs\.cz|prace\.cz|justjoin\.it|nofluffjobs\.com|bulldogjob\.pl|solid\.jobs|itjobs\.pt|landing\.jobs|getmanfred\.com|thehub\.io|joinup\.ch|remotli\.ch|swissdevjobs\.ch|devitjobs\.[a-z]+|welcometothejungle\.com|arbeitnow\.com|himalayas\.app|remotive\.com|jobicy\.com|getro\.com)$/;
export function linkType(url, company = '') {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return 'unknown'; }
  if (AGGREGATOR_HOSTS.test(host)) return 'aggregator';
  if (ATS_HOSTS.test(host)) return 'employer-ats';
  if (PUBLIC_BOARDS.test(host)) return 'board';
  const slug = fold(company).replace(/[^a-z0-9]/g, '');
  if (slug.length >= 4 && host.replace(/[^a-z0-9]/g, '').includes(slug)) return 'employer-site';
  return 'other';
}
export const LINK_RANK = { 'employer-ats': 0, 'employer-site': 0, other: 2, board: 3, aggregator: 4, unknown: 5 };

// ---------- duplicates ----------
const LEGAL = /\b(gmbh|ag|se|bv|b\.v\.|nv|n\.v\.|ltd|limited|inc|llc|sas|sarl|sa|ab|as|aps|oy|oyj|spa|srl|s\.r\.l\.|sl|s\.l\.|lda|plc|co|kg|ug|mbh|group|holding)\b\.?/g;
export function normCompany(c) { return fold(c).replace(LEGAL, ' ').replace(/[^a-z0-9]+/g, ' ').trim(); }
export function normTitle(t) {
  return fold(t)
    .replace(/\((?:[mfwdhx*/ ]|all genders|gn|nb)+\)/g, ' ').replace(/\b[mfwdhx](?:\/[mfwdhx]){1,3}\b/g, ' ')
    .replace(/[-–—]\s*(?:remote|hybrid|on-?site)\b/g, ' ').replace(/[^a-z0-9+#.]+/g, ' ').trim();
}
export const dedupKey = (row) => [normCompany(row.company), normTitle(row.title), fold(row.city || row.country || '')].join('|');

// ---------- salary from pipeline cell ----------
export function parseCompCell(cell) {
  const m = /^([\d.,]+)(?:\s*-\s*([\d.,]+))?(?:\s+([A-Z]{3}))?$/.exec(String(cell ?? '').trim());
  if (!m) return null;
  const n = (s) => (s ? Number(s.replace(/,/g, '')) : null);
  const min = n(m[1]);
  const max = n(m[2]) ?? min;
  return Number.isFinite(min) ? { min, max, currency: m[3] || '' } : null;
}

// ---------- pipeline.md + scan-history.tsv ----------
export function parsePipeline(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const m = /^- \[ \]\s+(https?:\/\/\S+)\s*(?:\|(.*))?$/.exec(line);
    if (!m) continue;
    const cells = (m[2] ?? '').split(' | ').map((s) => s.trim());
    const labeled = (c) => /^(posted|trust|yrs|note|rank):/.test(c ?? '');
    const company = cells[0] ?? '';
    const title = cells[1] ?? '';
    const location = labeled(cells[2]) ? '' : cells[2] ?? '';
    const comp = labeled(cells[3]) ? '' : cells[3] ?? '';
    const posted = (cells.find((c) => c?.startsWith('posted:')) ?? '').replace('posted:', '').trim();
    rows.push({ url: m[1], company, title, location, comp, posted });
  }
  return rows;
}
export function parseTsv(text) {
  const lines = text.split('\n').filter(Boolean);
  if (lines.length < 2) return [];
  const head = lines[0].split('\t');
  return lines.slice(1).map((l) => { const c = l.split('\t'); return Object.fromEntries(head.map((h, i) => [h, c[i] ?? ''])); });
}

// ---------- JD cache + fetch ----------
const JD_DIR = join(CACHE, 'europe-jd');
const jdPath = (url) => join(JD_DIR, createHash('sha1').update(url).digest('hex').slice(0, 20) + '.txt');
export function cachedJd(url) {
  const p = jdPath(url);
  if (!existsSync(p)) return { text: '', tried: false };
  const text = readFileSync(p, 'utf8');
  if (text) return { text, tried: true };
  // empty file = a miss; retry after 3 days
  return { text: '', tried: Date.now() - statSync(p).mtimeMs < 3 * 86400_000 };
}
const applyPath = (url) => jdPath(url).replace(/\.txt$/, '.apply');
export const cachedApply = (url) => (existsSync(applyPath(url)) ? readFileSync(applyPath(url), 'utf8').trim() : '');
function fetchJd(url) {
  return new Promise((resolve) => {
    const child = spawn('node', ['fetch-jd.mjs', url], { cwd: ENGINE, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 25_000);
    child.stdout.on('data', (d) => { if (out.length < 40_000) out += d; });
    child.on('close', (code) => { clearTimeout(timer); resolve(code === 0 ? out : ''); });
    child.on('error', () => { clearTimeout(timer); resolve(''); });
  });
}
async function fetchMany(urls, limit, concurrency = 4) {
  mkdirSync(JD_DIR, { recursive: true });
  const queue = urls.slice(0, limit);
  let done = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      const url = queue.shift();
      let text = '';
      const board = await fetchBoardJd(url);
      if (board) { text = board.text; if (board.applyUrl) writeFileSync(applyPath(url), board.applyUrl); }
      else text = await fetchJd(url);
      writeFileSync(jdPath(url), text);
      done++;
    }
  }));
  return done;
}

// ---------- match % ----------
const WEIGHTS = { title: 0.2, skills: 0.2, stack: 0.15, domain: 0.05, experience: 0.1, language: 0.1, location: 0.05, permit: 0.15 };
export function computeMatch(c) {
  const parts = {};
  if (c.title != null) parts.title = c.title;
  if (c.skills != null) parts.skills = c.skills;
  if (c.stack != null) parts.stack = c.stack;
  if (c.domain != null) parts.domain = c.domain;
  if (c.experience != null) parts.experience = c.experience;
  if (c.language != null) parts.language = c.language;
  if (c.location != null) parts.location = c.location;
  if (c.permit != null) parts.permit = c.permit;
  let wSum = 0, acc = 0;
  for (const [k, v] of Object.entries(parts)) { wSum += WEIGHTS[k]; acc += WEIGHTS[k] * v; }
  if (!wSum) return { pct: null, basis: '' };
  let pct = Math.round((acc / wSum) * 100);
  if (!c.jdRead) pct = Math.min(pct, 80);            // title/location only: an estimate, never a high score
  if (c.blocker) pct = Math.min(pct, 25);
  return { pct, basis: Object.keys(parts).join('+') };
}

async function loadPrescore() {
  try { return await import(pathToFileURL(join(ENGINE, 'prescore.mjs')).href); } catch { return null; }
}

// ---------- main ----------
export async function enrich({ days = 60, fetchLimit = 60, noFetch = false, eu = loadEurope(), now = new Date() } = {}) {
  const pipeline = parsePipeline(read(join(DATA, 'data', 'pipeline.md')));
  const history = new Map(parseTsv(read(join(DATA, 'data', 'scan-history.tsv'))).map((r) => [r.url, r]));
  const profile = loadYamlFile(join(DATA, 'config', 'profile.yml')) ?? {};
  const cv = read(join(DATA, 'cv.md'));
  const geo = buildGeo(eu);
  const rates = await loadRates({ cacheHours: eu.settings.fx_cache_hours ?? 24 });
  const prescore = await loadPrescore();
  const targets = prescore?.profileTargets ? prescore.profileTargets(profile) : { primary: [], archetypes: [] };
  const myYears = Number(profile?.candidate?.years_of_experience);
  const authorized = new Set(((profile?.location?.authorized_in) ?? []).map((n) => fold(n)));
  const authorizedCodes = new Set(Object.values(eu.countries).filter((p) => [p.name, ...p.aliases].some((n) => authorized.has(fold(n)))).map((p) => p.code));
  const myLangs = eu.candidate?.languages ?? {};
  const cutoff = new Date(now.getTime() - days * 86400_000).toISOString().slice(0, 10);

  let rows = pipeline.map((p) => {
    const h = history.get(p.url) ?? {};
    const g = detectGeo(p.location, geo, eu);
    return { ...p, first_seen: h.first_seen ?? '', source: h.portal ?? '', posted_at: (p.posted || h.posted_at || '').slice(0, 10), geo: g, hist: h };
  }).filter((r) => !r.first_seen || r.first_seen >= cutoff);

  // JD text: cached, plus a bounded number of fresh fetches for the newest rows
  if (!noFetch && fetchLimit > 0) {
    const need = rows.filter((r) => r.url.startsWith('http') && linkType(r.url, r.company) !== 'aggregator' && !cachedJd(r.url).tried)
      .sort((a, b) => (b.posted_at || b.first_seen).localeCompare(a.posted_at || a.first_seen)).map((r) => r.url);
    if (need.length) {
      process.stderr.write(`europe: reading ${Math.min(need.length, fetchLimit)} job descriptions (public ATS APIs, free)... `);
      await fetchMany(need, fetchLimit);
      process.stderr.write('done\n');
    }
  }

  const out = [];
  for (const r of rows) {
    const jd = cachedJd(r.url).text;
    const applyUrl = cachedApply(r.url);
    const jdRead = jd.length > 200;
    const text = `${r.title}\n${jd}`;
    const permit = detectPermit(jd);
    const langs = detectLanguages(jd);
    const wp = detectWorkplace({ location: r.location, title: r.title, text: jd });
    const postLang = jdRead ? postingLanguage(jd) : '';
    const years = jdRead ? detectYears(jd) : null;
    const countries = r.geo.countries.length ? r.geo.countries : (SOURCE_COUNTRY[String(r.source).replace(/-api$/, '')] ? [SOURCE_COUNTRY[String(r.source).replace(/-api$/, '')]] : []);
    const country = countries[0] ?? '';
    const flags = [];

    // salary: the pipeline cell, else a figure stated in the JD
    let salary = '', eurMid = null;
    let comp = parseCompCell(r.comp);
    let statedPeriod = null;
    if (!comp && jdRead && prescore?.extractJdComp) {
      const f = prescore.extractJdComp(jd).annual.find((a) => !a.nonSalary && a.currency);
      if (f) { comp = { min: f.min, max: f.max, currency: f.currency }; statedPeriod = 'annual'; }
    }
    if (comp) {
      if (!comp.currency && country) comp.currency = eu.countries[country]?.currency ?? '';
      const d = describeSalary({ ...comp, statedPeriod, rates: rates.rates, hoursPerYear: eu.settings.hours_per_year });
      salary = d.display; eurMid = d.eurMid;
    }

    // freshness
    const dateStr = r.posted_at || r.first_seen;
    const age = dateStr ? Math.max(0, Math.floor((now - new Date(dateStr)) / 86400_000)) : null;
    const freshness = age == null ? 'unknown' : age <= 3 ? 'new' : age <= 14 ? 'recent' : age <= 30 ? 'aging' : 'old';
    if (!r.posted_at) flags.push('no-posting-date');
    if (freshness === 'old') flags.push('old');
    const lt0 = linkType(r.url, r.company);
    const applyType = applyUrl ? linkType(applyUrl, r.company) : '';
    const lt = ['employer-ats', 'employer-site'].includes(applyType) ? applyType : lt0;
    if (lt === 'aggregator') flags.push('aggregator-link');
    if (countries.length > 1) flags.push('multi-country');

    // match components
    const comps = { jdRead, blocker: false };
    const reasons = [];
    if (prescore?.scoreTitle) {
      const t = prescore.scoreTitle(r.title, targets);
      if (!t.unknown) { comps.title = t.score / 5; reasons.push(`title ${t.score >= 4 ? 'fits' : t.score >= 3 ? 'partly fits' : 'is off-target'}`); }
      if (prescore.scoreDomain) { const d = prescore.scoreDomain(r.title); if (!d.unknown) comps.domain = d.score / 5; }
      if (jdRead && prescore.scoreRequirements) {
        const q = prescore.scoreRequirements(jd, cv);
        if (!q.unknown) { comps.skills = q.score / 5; reasons.push(`skills ${q.score >= 4 ? 'match your CV' : q.score >= 3 ? 'partly match' : 'have gaps'}`); }
      }
    }
    // Stack: your own house rule (europe.yml candidate.stack), read from the title and, when read, the description.
    const stackCfg = eu.candidate?.stack ?? {};
    const has = (terms, hay) => (terms ?? []).filter((t) => new RegExp(`(?<![A-Za-z0-9])${String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'i').test(hay));
    const preferHit = has(stackCfg.prefer, `${r.title}\n${jd}`);
    const avoidTitle = has(stackCfg.avoid_if_main, r.title);
    const avoidBody = jdRead ? has(stackCfg.avoid_if_main, jd.slice(0, 3000)) : [];
    if (preferHit.length) { comps.stack = 1; reasons.push(`stack: ${preferHit.slice(0, 2).join('/')}`); }
    else if (avoidTitle.length) { comps.stack = 0.1; reasons.push(`main stack ${avoidTitle[0]} (your rule: skip)`); flags.push(`stack:${avoidTitle[0].toLowerCase()}`); }
    else if (avoidBody.length >= 2) { comps.stack = 0.3; reasons.push(`stack leans ${avoidBody[0]}`); }
    if (years != null && Number.isFinite(myYears)) {
      comps.experience = years <= myYears + 1 ? 1 : years <= myYears + 2 ? 0.6 : 0.2;
      reasons.push(`asks ${years}+ yrs (you ${myYears})`);
    }
    // language
    let langFit = null;
    const needLocal = langs.filter((l) => l.level === 'required' && !['fluent', 'native', 'b2', 'c1', 'c2'].includes(String(myLangs[l.lang] ?? '').toLowerCase()));
    const plusLocal = langs.filter((l) => l.level === 'plus' && !myLangs[l.lang]);
    if (needLocal.length) { langFit = 0.1; reasons.push(`${needLocal.map((l) => l.lang.toUpperCase()).join('/')} required (you: none)`); flags.push(`language:${needLocal.map((l) => l.lang).join('+')}-required`); }
    else if (plusLocal.length) { langFit = 0.8; reasons.push(`${plusLocal.map((l) => l.lang.toUpperCase()).join('/')} is a plus`); }
    else if (jdRead && postLang && postLang !== 'en' && !myLangs[postLang]) { langFit = 0.35; flags.push(`posting-in-${postLang}`); reasons.push(`posting written in ${postLang.toUpperCase()}`); }
    else if (jdRead && postLang === 'en') langFit = 0.9;
    if (langFit != null) comps.language = langFit;
    // location
    if (country) comps.location = wp.remote_scope === 'country-locked' ? 0.6 : 1;
    // permit
    let permitFit = null;
    const inAuthorized = country && authorizedCodes.has(country);
    if (jdRead && (permit.sponsorship === 'no' || permit.eu_auth === 'required') && !inAuthorized) {
      permitFit = 0.05; comps.blocker = true;
      flags.push(permit.sponsorship === 'no' ? 'blocker:no-sponsorship' : 'blocker:eu-work-authorization');
      reasons.push(permit.sponsorship === 'no' ? 'states no sponsorship' : 'needs EU work authorization');
    } else if (inAuthorized) permitFit = 1;
    else if (country) {
      if (permit.sponsorship === 'offers') { permitFit = 1; reasons.push('sponsorship offered'); }
      else if (permit.relocation === 'yes') { permitFit = 0.8; reasons.push('relocation offered'); }
      else permitFit = jdRead ? 0.5 : null;
      if (permit.sponsorship === 'unstated' && jdRead) reasons.push('permit not stated');
    }
    if (permitFit != null) comps.permit = permitFit;
    if (permit.residency !== 'unstated' && country && !inAuthorized) flags.push(`residency:${permit.residency}`);
    const m = computeMatch(comps);

    out.push({
      url: r.url, apply_url: applyUrl, first_seen: r.first_seen, posted_at: r.posted_at, age_days: age ?? '', freshness, source: r.source, link_type: lt,
      company: r.company, title: r.title, country, countries: countries.join('+'), city: r.geo.city,
      workplace: wp.workplace, remote_scope: wp.remote_scope, salary, salary_eur_annual: eurMid ?? '', fx_date: salary ? rates.date : '',
      sponsorship: jdRead ? permit.sponsorship : 'not-read', relocation: jdRead ? permit.relocation : 'not-read',
      eu_auth: jdRead ? permit.eu_auth : 'not-read', residency: jdRead ? permit.residency : 'not-read',
      languages: langs.filter((l) => l.level !== 'not_required').map((l) => `${l.lang}:${l.level}`).join(' '),
      posting_language: postLang, years_req: years ?? '', jd_read: jdRead ? 'yes' : 'no',
      match_pct: m.pct ?? '', match_basis: m.basis + (jdRead ? '' : ' (JD not read)'), match_reason: reasons.slice(0, 4).join('; '), dup_of: '', flags: flags.join(' '),
      _key: dedupKey({ company: r.company, title: r.title, city: r.geo.city, country }),
    });
  }

  // duplicates: same company + title + place. Keep the best link (employer direct, then newest).
  const groups = new Map();
  for (const row of out) { if (!groups.has(row._key)) groups.set(row._key, []); groups.get(row._key).push(row); }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => (LINK_RANK[a.link_type] - LINK_RANK[b.link_type]) || String(b.posted_at || b.first_seen).localeCompare(String(a.posted_at || a.first_seen)));
    for (const dup of g.slice(1)) dup.dup_of = g[0].url;
  }
  for (const row of out) delete row._key;
  return { rows: out, rates, jdFetched: out.filter((r) => r.jd_read === 'yes').length };
}

const esc = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
export function toTsv(rows) {
  return [COLUMNS.join('\t'), ...rows.map((r) => COLUMNS.map((c) => esc(r[c])).join('\t'))].join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const val = (f, d) => { const i = args.indexOf(f); return i >= 0 ? Number(args[i + 1]) : d; };
  try {
    const { rows, rates, jdFetched } = await enrich({ days: val('--days', 60), fetchLimit: val('--fetch', 60), noFetch: args.includes('--no-fetch') });
    ensureDir(join(DATA, 'data'));
    writeFileSync(INDEX_TSV, toTsv(rows));
    const dup = rows.filter((r) => r.dup_of).length;
    console.log(`europe: ${rows.length} postings indexed (${jdFetched} descriptions read, ${dup} duplicates, FX ${rates.source}${rates.date ? ' ' + rates.date : ''}) -> ${INDEX_TSV}`);
    if (args.includes('--json')) console.log(JSON.stringify(rows, null, 2));
  } catch (e) {
    console.error(`europe enrich failed: ${e.stack || e.message}`);
    process.exit(1);
  }
}
