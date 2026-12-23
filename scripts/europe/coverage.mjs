#!/usr/bin/env node
// coverage.mjs — how well is each country covered? Free: reads config and the last scan's own summary.
//
//   node scripts/europe/coverage.mjs                     all countries
//   node scripts/europe/coverage.mjs --countries NL,SE   some countries
//   node scripts/europe/coverage.mjs --md                also write my-data/output/europe-coverage.md
//
// A tier describes the SOURCES, never the market. Nothing here ever says "complete": no job search tool is.
//   good     a national employment service, or 2+ all-sector country boards (not tech-only) with 50+ postings each, AND 5+ company boards watched AND >=3 sources returned postings
//   partial  a country board with real depth, or >=2 sources and >=5 postings, but not the full set above
//   limited  at most one source returned postings, or only pan-European boards did: a sample, not the market
//   none     nothing came back (or nothing is configured)
import { writeFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, CACHE, INDEX_TSV, read, loadEurope, loadYamlFile, loadYamlText, parseSelection, ensureDir, COMPANIES_YML } from './lib.mjs';

export const SCAN_OUT = join(CACHE, 'europe-last-scan.txt');
export const SWEEP_OUT = join(CACHE, 'europe-last-sweep.txt');

/** Parse the "Per source" table of a scan summary into [{name, fetched, new, failed}]. */
export function parseSourceTable(text) {
  const rows = [];
  let inTable = false;
  for (const line of String(text ?? '').split('\n')) {
    if (/^Per source/.test(line)) { inTable = true; continue; }
    if (!inTable) continue;
    if (/^\s*Source\s+fetched/.test(line)) continue;
    if (/^\s*other =/.test(line) || /^[A-Z]/.test(line) && !/^\s/.test(line)) break;
    const m = /^\s*(.+?)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(line);
    if (!m) continue;
    const name = m[1].replace(/\s*✗\s*/g, '').trim();
    if (name === 'Total') continue;
    rows.push({ name, failed: /✗/.test(line), fetched: Number(m[2]), source_dropped: Number(m[3]), title: Number(m[4]), location: Number(m[5]), age: Number(m[6]), other: Number(m[7]), seen: Number(m[8]), new: Number(m[9]) });
  }
  return rows;
}
export function parseSweep(text) {
  const t = String(text ?? '');
  const m = /Companies scanned:\s+(\d+)\s+of\s+(\d+)/.exec(t);
  const un = /Unreachable boards:\s+(\d+)/.exec(t);
  return m ? { scanned: Number(m[1]), total: Number(m[2]), unreachable: un ? Number(un[1]) : 0 } : null;
}
const parseIndex = (text) => {
  const lines = text.split('\n').filter(Boolean);
  if (lines.length < 2) return [];
  const head = lines[0].split('\t');
  return lines.slice(1).map((l) => { const c = l.split('\t'); return Object.fromEntries(head.map((h, i) => [h, c[i] ?? ''])); });
};

const kindOf = (eu, provider) => {
  for (const [kind, list] of Object.entries(eu.provider_kinds ?? {})) if ((list ?? []).includes(provider)) return kind;
  return 'other';
};

/** Pure: build the per-country coverage from config + last-run facts. */
export function computeCoverage({ eu, base, companies, tableRows, sweep, indexRows, selection, apifyOn }) {
  const tableByName = new Map(tableRows.map((r) => [r.name, r]));
  const sharedRemote = eu.shared_sources.filter((s) => s.enabled !== false && kindOf(eu, s.provider) === 'remote').length;
  const sharedPan = eu.shared_sources.filter((s) => s.enabled !== false && kindOf(eu, s.provider) !== 'remote').length;
  const result = [];
  for (const code of selection) {
    const p = eu.countries[code];
    const isDE = code === 'DE';
    const entries = isDE
      ? (base.job_boards ?? []).filter((b) => b.enabled !== false).map((b) => ({ name: b.name, provider: b.provider, scoped: true }))
      : p.sources.filter((s) => s.enabled !== false).map((s) => ({ name: `[${code}] ${s.name}`, provider: s.provider, scoped: true }));
    const national = entries.filter((e) => ['national', 'country'].includes(kindOf(eu, e.provider)) && e.provider !== 'apify');
    const apify = entries.filter((e) => e.provider === 'apify');
    const watched = isDE ? (base.tracked_companies ?? []).filter((c) => c.enabled !== false).length : (companies[code] ?? []).length;
    const scoped = entries.map((e) => tableByName.get(e.name)).filter(Boolean);
    const fetchedTotal = scoped.reduce((a, r) => a + r.fetched, 0);
    const keptNew = scoped.reduce((a, r) => a + r.new, 0);
    const ran = entries.map((e) => ({ ...e, row: tableByName.get(e.name) })).filter((e) => e.row);
    const okSources = ran.filter((e) => !e.row.failed && e.row.fetched > 0);
    const failed = ran.filter((e) => e.row.failed).map((e) => e.name);
    const idx = indexRows.filter((r) => r.countries?.split('+').includes(code));
    // Private parsers (my-data/local) are not in the scan table; judge them by the postings they put in the index.
    const parserRows = isDE ? [] : (p.parsers ?? []).filter((t) => t.enabled !== false && t.coverage_kind);
    const parserOk = parserRows.some((t) => idx.some((r) => r.source === 'local-parser'));
    const parserNational = parserRows.some((t) => t.coverage_kind === 'national') && parserOk;
    const scopedProviders = new Set(entries.map((e) => e.provider));
    const sharedContributing = new Set(idx.map((r) => String(r.source).replace(/-api$/, '')).filter((src) => src && !scopedProviders.has(src)));
    const returnedSources = okSources.length + sharedContributing.size + (parserOk && !sharedContributing.has('local-parser') ? 1 : 0);
    // A national employment service, or at least two country/tech boards that each returned 50+ postings, is real depth.
    const nationalOk0 = national.some((e) => { const r = tableByName.get(e.name); return r ? !r.failed && r.fetched > 0 : idx.some((x) => x.source === `${e.provider}-api` || x.source === e.provider); });
    const nationalOk = nationalOk0 || parserNational;
    const nationalStrong0 = entries.some((e) => kindOf(eu, e.provider) === 'national' && (tableByName.get(e.name)?.fetched ?? 0) > 0);
    const nationalStrong = nationalStrong0 || parserNational;
    // Tech-niche boards show only part of a market, so they never lift a country to 'good' on their own.
    const NICHE = new Set(['germantechjobs', 'remotli', 'solidjobs', 'justjoin', 'nofluffjobs', 'bulldogjob', 'itjobs', 'manfred', 'joinup']);
    const deepBoards = ran.filter((e) => ['country', 'national'].includes(kindOf(eu, e.provider)) && !NICHE.has(e.provider) && !e.row.failed && e.row.fetched >= 50).length;
    const direct = idx.filter((r) => ['employer-ats', 'employer-site'].includes(r.link_type)).length;
    // "Searched" = the last scan ran at least one of this country's sources (or its postings are already indexed).
    const haveRun = ran.length > 0 || idx.length > 0;
    let tier;
    if (!haveRun) tier = 'not-run';
    else if (!returnedSources && !idx.length) tier = 'none';
    else if ((nationalStrong || deepBoards >= 2) && watched >= 5 && returnedSources >= 3) tier = 'good';
    else if (nationalOk || deepBoards >= 1 || (returnedSources >= 2 && idx.length >= 5)) tier = 'partial';
    else tier = 'limited';

    const gaps = [];
    if (!haveRun) gaps.push(`${p.name} was not part of the last scan: run ./jobs scan --countries ${code}`);
    if (!national.length) gaps.push(`no national or country job board is configured for ${p.name}`);
    else if (haveRun && !nationalOk) gaps.push(`the ${p.name} job board(s) returned nothing in the last run`);
    if (failed.length) gaps.push(`failed in the last run: ${failed.join(', ')}`);
    if (!apify.length || !apifyOn) gaps.push('LinkedIn, Indeed, Glassdoor and StepStone are not searched (Apify is off outside Germany)');
    gaps.push(`${watched} company career boards watched${sweep ? `; sweep read ${sweep.scanned} of ${sweep.total} public ATS boards` : '; reverse-ATS sweep not run (add --sweep)'}`);
    gaps.push('employers on their own career sites or Workday/SuccessFactors portals are only covered if listed in europe.yml');
    result.push({
      code, name: p.name, tier, sources_configured: entries.length, shared_pan_eu: sharedPan, shared_remote: sharedRemote,
      national_boards: [...new Set(national.map((e) => e.name.replace(/^\[[A-Z]{2}\]\s*/, '').replace(/\s+[—-]\s+.*$/, '')))], national_ok: nationalOk, searched: haveRun, companies_watched: watched,
      fetched: fetchedTotal, kept_new: keptNew, country_sources_ok: okSources.length, country_sources_total: entries.length, shared_contributing: sharedContributing.size, sources_returned: returnedSources, postings_indexed: idx.length, direct_links: direct, failed, gaps,
    });
  }
  return result;
}

const TIER_LABEL = {
  good: '🟢 Good (still not complete)', partial: '🟡 Partial', limited: '🟠 Limited: a sample, not the market',
  none: '🔴 None returned', 'not-run': '⚪ Not run yet',
};
export function renderCoverage(rows, meta = {}) {
  const lines = [];
  lines.push('# European search coverage', '');
  if (meta.scanAt) lines.push(`Last scan: ${meta.scanAt}${meta.stale ? ' (more than 3 days old)' : ''}. Tiers describe which sources were searched, not how many jobs exist. A "Good" country is still not a complete search.`, 'A low "kept" number can come from your title and location filters in portals.yml (for example "Senior" is excluded), not from missing sources. Company boards are counted as watched; their postings are in the pending total.', '');
  lines.push('| Country | Coverage | Sources run | Country job boards (tech boards count) | Company boards watched | Read from country boards -> new after your filters | Pending postings | Direct employer links |', '|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    lines.push(`| ${r.name} (${r.code}) | ${TIER_LABEL[r.tier]} | ${r.country_sources_ok}/${r.country_sources_total} country sources returned results; ${r.shared_contributing} shared boards contributed | ${r.national_boards.length ? r.national_boards.join(', ') + (!r.searched ? ' (not run)' : r.national_ok ? '' : ' (no results)') : 'none'} | ${r.companies_watched} | ${r.fetched} -> ${r.kept_new} | ${r.postings_indexed} | ${r.direct_links} |`);
  }
  lines.push('');
  for (const r of rows.filter((x) => x.tier !== 'good')) {
    lines.push(`**${r.name}: ${TIER_LABEL[r.tier]}.** Not covered or not working:`);
    for (const g of r.gaps) lines.push(`- ${g}`);
    lines.push('');
  }
  return lines.join('\n');
}
export const renderCompact = (rows) => rows.map((r) => `${r.code}  ${TIER_LABEL[r.tier].replace(/ \(.*|:.*/, '').padEnd(14)} ${String(r.postings_indexed).padStart(4)} postings  ${r.country_sources_ok}/${r.country_sources_total} country sources ok  ${r.companies_watched} company boards  ${r.national_boards.length ? 'country board: ' + (!r.searched ? 'not run' : r.national_ok ? 'yes' : 'NO RESULTS') : 'no country board'}`).join('\n');

/** Everything the CLI and the digest need: coverage rows + when the last scan ran. */
export function loadCoverage(selection, eu = loadEurope()) {
  const base = loadYamlText(read(join(DATA, 'portals.yml'))) ?? {};
  const companies = loadYamlFile(COMPANIES_YML) ?? {};
  const indexRows = parseIndex(read(INDEX_TSV));
  const rows = computeCoverage({
    eu, base, companies, tableRows: parseSourceTable(read(SCAN_OUT)), sweep: parseSweep(read(SWEEP_OUT)), indexRows, selection,
    apifyOn: (base.job_boards ?? []).some((b) => b.provider === 'apify' && b.enabled !== false),
  });
  const scanAt = existsSync(SCAN_OUT) ? new Date(statSync(SCAN_OUT).mtimeMs).toISOString().slice(0, 16).replace('T', ' ') : '';
  const stale = existsSync(SCAN_OUT) && Date.now() - statSync(SCAN_OUT).mtimeMs > 3 * 86400_000;
  return { rows, scanAt, stale, indexRows };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  try {
    const eu = loadEurope();
    const known = Object.keys(eu.countries);
    let selection;
    try { selection = args.some((a) => a.startsWith('--countries') || a === '--europe') ? parseSelection(args, eu) : known.filter((c) => eu.countries[c].default_europe !== false); } catch (e) { console.error(`europe: ${e.message}`); process.exit(2); }
    const { rows, scanAt, stale } = loadCoverage(selection, eu);
    const md = renderCoverage(rows, { scanAt, stale });
    if (args.includes('--md')) { ensureDir(join(DATA, 'output')); writeFileSync(join(DATA, 'output', 'europe-coverage.md'), md + '\n'); }
    console.log(args.includes('--compact') ? renderCompact(rows) : md);
  } catch (e) { console.error(`europe coverage failed: ${e.stack || e.message}`); process.exit(1); }
}
