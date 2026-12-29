// digest-section.mjs — the "Europe" part of the daily digest. Returns markdown lines.
// Renders nothing unless the index holds postings outside Germany, so a Germany-only digest is unchanged.
import { loadEurope } from './lib.mjs';
import { loadCoverage, renderCompact } from './coverage.mjs';

const TIER_ICON = { good: '🟢', partial: '🟡', limited: '🟠', none: '🔴', 'not-run': '⚪' };
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const isBlocked = (r) => /\bblocker:/.test(r.flags);

// Ranking = match % plus a freshness bonus plus a direct-link bonus. Blocked postings always go last.
// new (<=3 d) +6, recent (<=14 d) +3, aging 0, old -10, unknown date -3; employer link +5, board 0, aggregator -8.
const FRESH_BONUS = { new: 6, recent: 3, aging: 0, old: -10, unknown: -3 };
const LINK_BONUS = { 'employer-ats': 5, 'employer-site': 5, other: 0, board: 0, aggregator: -8, unknown: -3 };
export const rankScore = (r) => (Number(r.match_pct) || 40) + (FRESH_BONUS[r.freshness] ?? ageBonus(r.age_days)) + (LINK_BONUS[r.link_type] ?? 0);
const ageBonus = (age) => (age === '' || age == null ? -3 : Number(age) <= 3 ? 6 : Number(age) <= 14 ? 3 : Number(age) <= 30 ? 0 : -10);
export function rankRows(rows) {
  return [...rows].sort((a, b) => (isBlocked(a) - isBlocked(b)) || (rankScore(b) - rankScore(a)));
}

export function europeSection(indexRows, { limit = 25, eu } = {}) {
  const abroad = indexRows.filter((r) => r.country && r.country !== 'DE');
  if (!abroad.length) return [];
  const noCountry = indexRows.filter((r) => !r.country && !r.dup_of).length;
  eu ??= loadEurope();
  const nameOf = (code) => eu.countries[code]?.name ?? code;
  const unique = abroad.filter((r) => !r.dup_of);
  const dupes = abroad.length - unique.length;
  const blocked = unique.filter(isBlocked);
  const usable = rankRows(unique.filter((r) => !isBlocked(r)));
  const countries = [...new Set(unique.map((r) => r.country))];
  const { rows: cov, scanAt, stale } = loadCoverage(countries, eu);

  const out = ['## Europe: new postings (ranked)', ''];
  out.push(`${unique.length} postings outside Germany, ${dupes} duplicates removed, ${blocked.length} blocked by a stated permit rule, ${usable.filter((r) => r.jd_read !== 'yes').length} of the ${usable.length} usable ones without a read job description (permit and language unknown, match % is an estimate).`, '');
  out.push(`**How well each country was searched** (last scan ${scanAt || 'unknown'}${stale ? ', over 3 days old' : ''}). No tier means complete:`, '');
  for (const r of cov) out.push(`- ${TIER_ICON[r.tier]} **${r.name}**: ${r.tier}${r.tier === 'limited' || r.tier === 'none' ? ' — treat these as a sample, not the market' : ''}; ${r.country_sources_ok}/${r.country_sources_total} country sources, ${r.companies_watched} company boards, ${r.postings_indexed} postings`);
  out.push('');
  out.push('| Match | Role | Company | Where | Mode | Salary | Exp. | Language | Permit | Age | Link | Source |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of usable.slice(0, limit)) {
    const where = r.countries && r.countries.includes('+') ? `${r.city ? r.city + ', ' : ''}${r.countries.split('+').map(nameOf).join('/')}` : [r.city, nameOf(r.country)].filter(Boolean).join(', ');
    const mode = r.workplace === 'unknown' ? 'not stated' : r.workplace + (r.remote_scope && r.remote_scope !== 'unknown' ? ` (${r.remote_scope})` : r.remote_scope === 'unknown' ? ' (scope not stated)' : '');
    const permit = r.jd_read !== 'yes' ? 'not read' : [r.sponsorship === 'offers' ? 'sponsors' : r.sponsorship === 'no' ? 'NO sponsorship' : 'sponsorship not stated', r.relocation === 'yes' ? 'relocation' : ''].filter(Boolean).join(', ');
    const lang = r.languages ? r.languages.replace(/:/g, ' ') : (r.jd_read === 'yes' ? 'none stated' : 'not read');
    const direct = r.apply_url && ['employer-ats', 'employer-site'].includes(r.link_type) ? r.apply_url : ['employer-ats', 'employer-site'].includes(r.link_type) ? r.url : '';
    const link = direct ? `[employer](${direct})` : r.link_type === 'board' ? 'via board' : r.link_type;
    out.push(`| ${r.match_pct ? r.match_pct + '%' : '—'} | [${cell(r.title).slice(0, 70)}](${r.url}) | ${cell(r.company)} | ${cell(where)} | ${cell(mode)} | ${cell(r.salary) || 'not stated'} | ${r.years_req ? r.years_req + '+ yrs' : '—'} | ${cell(lang)} | ${cell(permit)} | ${r.age_days === '' ? '?' : r.age_days + ' d'} | ${link} | ${cell(r.source.replace(/-api$/, ''))} |`);
  }
  if (usable.length > limit) out.push('', `_+${usable.length - limit} more in my-data/data/europe-index.tsv._`);
  if (noCountry) out.push('', `_${noCountry} more postings have no location the tool can place in a country, so they are not shown here (see my-data/data/europe-index.tsv, country column empty)._`);
  out.push('', '_Order = match % + freshness (newer first) + direct employer link (employer links first). Match % comes from title, skills and stack (when the description was read), experience, language, location and permit. "via board" links go to the job board, not the employer; open them and apply on the employer\'s site. Permit text is read from the posting only: "not stated" is not "no"._', '');
  if (blocked.length) {
    out.push(`<details><summary>${blocked.length} postings blocked by a stated permit rule</summary>`, '');
    for (const r of blocked.slice(0, 15)) out.push(`- ${cell(r.company)}: [${cell(r.title).slice(0, 60)}](${r.url}) (${nameOf(r.country)}) — ${r.flags}`);
    out.push('', '</details>', '');
  }
  return out;
}
