// country-of.mjs — the country of a tracker row, shared by the daily digest and the applied view.
// From the report's Location line, else the pipeline row, scan history, saved JD or Europe index for the same URL.
// Never guessed: "not stated" when none of them says.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const ls = (d) => (existsSync(d) ? readdirSync(d) : []);
const tsv = (p) => {
  const lines = read(p).split('\n').filter(Boolean);
  if (lines.length < 2) return [];
  const head = lines[0].split('\t');
  return lines.slice(1).map((l) => {
    const c = l.split('\t');
    return Object.fromEntries(head.map((h, i) => [h, c[i] ?? '']));
  });
};

export async function makeCountryOf(data) {
  let europe = null;
  try { europe = (await import('./europe/lib.mjs')).loadEurope(join(data, 'config/europe.yml')); } catch { /* no Europe config */ }
  const packs = europe ? Object.values(europe.countries) : [{ code: 'DE', name: 'Germany', aliases: ['Deutschland'], cities: [] }];
  const reportFiles = ls(join(data, 'reports'));
  const indexRows = tsv(join(data, 'data/europe-index.tsv'));
  const pipelineLocation = new Map(
    read(join(data, 'data/pipeline.md')).split('\n').map((l) => l.match(/^- \[.\] (.+)$/)?.[1].split(' | ')).filter((c) => c?.[3]).map((c) => [c[0].trim(), c[3]]),
  );
  const historyLocation = new Map(tsv(join(data, 'data/scan-history.tsv')).filter((r) => r.location).map((r) => [r.url, r.location]));
  const norm = (s) => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const named = (text, key) => packs.filter((p) => key(p).some((t) => new RegExp(`(?<![a-z])${norm(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`).test(norm(text)))).map((p) => p.name);
  const inText = (text) => {
    const byName = named(text, (p) => [p.name, ...(p.aliases ?? [])]);
    return byName.length ? byName : named(text, (p) => p.cities ?? []);
  };
  // Looked-up values win: my-data/data/country-overrides.tsv (number, country, evidence).
  const overrides = new Map(
    read(join(data, 'data/country-overrides.tsv')).split('\n').filter((l) => /^\d+\t/.test(l)).map((l) => l.split('\t')).map(([n, c]) => [n.padStart(3, '0'), c]),
  );
  function countryOf(num) {
    if (overrides.has(num)) return overrides.get(num);
    const file = reportFiles.find((f) => f.startsWith(`${num}-`) && f.endsWith('.md'));
    const report = file ? read(join(data, 'reports', file)) : '';
    const url = report.match(/^\*\*URL:\*\*\s*(\S+)/m)?.[1];
    let found = inText(report.match(/^\*\*Location:\*\*(.*)$/m)?.[1] ?? '');
    if (!found.length && url) found = inText(pipelineLocation.get(url) ?? '');
    if (!found.length && url) found = inText(historyLocation.get(url) ?? '');
    if (!found.length && url?.startsWith('local:')) found = inText(read(join(data, url.slice(6))).match(/^\*\*Location:\*\*(.*)$/m)?.[1] ?? '');
    if (!found.length && url) {
      const codes = indexRows.find((r) => r.url === url || r.apply_url === url)?.country;
      found = packs.filter((p) => codes && codes.split('+').includes(p.code)).map((p) => p.name);
    }
    return found.join(' / ') || 'not stated';
  }
  return countryOf;
}
