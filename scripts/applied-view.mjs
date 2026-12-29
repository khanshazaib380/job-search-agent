#!/usr/bin/env node
// applied-view.mjs — rewrites my-data/output/applied.md from data/applications.md.
// Free (no Claude tokens). Read-only over your data except for that one file.
//   node scripts/applied-view.mjs [--data <dir>]
// Order: active applications first (Applied, Responded, Assessment, Interview, Offer, Hired), then Evaluated
// by score (best first), then closed (Rejected, Discarded, SKIP). Edits to applied.md are lost on refresh.
import { readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeCountryOf } from './country-of.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argIdx = process.argv.indexOf('--data');
const data = argIdx > -1 && process.argv[argIdx + 1] ? resolve(process.argv[argIdx + 1]) : resolve(here, '..', 'my-data');
const today = new Date().toISOString().slice(0, 10);

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const pad3 = (n) => String(n).replace(/\D/g, '').padStart(3, '0');
const scoreOf = (r) => parseFloat(r.score) || 0;

const rows = read(join(data, 'data/applications.md'))
  .split('\n')
  .filter((l) => /^\|\s*\d+\s*\|/.test(l))
  .map((l) => {
    const c = l.split('|').map((s) => s.trim());
    return { num: c[1], date: c[2], company: c[3], role: c[4], score: c[5], status: c[6], report: c[8] || '—' };
  });

const outDir = join(data, 'output');
const outputFiles = existsSync(outDir) ? readdirSync(outDir) : [];
const pdfLinks = (num) => {
  const files = outputFiles.filter((f) => f.startsWith(`${pad3(num)}-`) && f.endsWith('.pdf') && !f.includes('.overflow'));
  const cover = files.filter((f) => /-cover-/.test(f)).map((f) => `[cover](${f})`);
  const cv = files.filter((f) => /-cv-/.test(f)).map((f) => `[CV](${f})`);
  const all = [...cover, ...cv];
  return all.length ? all.join(' · ') : '—';
};

const countryOf = await makeCountryOf(data);

const ACTIVE = ['Applied', 'Responded', 'Assessment', 'Interview', 'Offer', 'Hired'];
const CLOSED = ['Rejected', 'Discarded', 'SKIP'];
const norm = (s) => s.replace(/\*\*/g, '').trim();
const known = new Set([...ACTIVE, 'Evaluated', 'Speculative', ...CLOSED].map((s) => s.toLowerCase()));
const byStatus = (s) => rows.filter((r) => norm(r.status).toLowerCase() === s.toLowerCase());

const table = (rs, sort) => {
  const sorted = [...rs].sort(sort);
  return [
    '| # | Date | Company | Country | Role | Score | Report | PDFs |',
    '|---|---|---|---|---|---|---|---|',
    ...sorted.map((r) => `| ${r.num} | ${r.date} | ${r.company} | ${countryOf(pad3(r.num))} | ${r.role} | ${r.score} | ${r.report} | ${pdfLinks(r.num)} |`),
  ];
};
const byDateThenNum = (a, b) => a.date.localeCompare(b.date) || Number(a.num) - Number(b.num);
const byScore = (a, b) => scoreOf(b) - scoreOf(a) || Number(a.num) - Number(b.num);

const sections = [];
const counts = [];
for (const s of [...ACTIVE, 'Evaluated', 'Speculative', ...CLOSED]) {
  const rs = byStatus(s);
  if (!rs.length) continue;
  counts.push(`${s} ${rs.length}`);
  sections.push(`## ${s} (${rs.length})`, '', ...table(rs, s === 'Evaluated' ? byScore : byDateThenNum), '');
}
const other = rows.filter((r) => !known.has(norm(r.status).toLowerCase()));
if (other.length) {
  counts.push(`Other ${other.length}`);
  sections.push(`## Other statuses (${other.length})`, '', ...table(other, byDateThenNum), '');
}

const out = [
  '# Applied View',
  '',
  `_Generated ${today} from \`data/applications.md\`. Read-only: edits here are lost on refresh. Order: active applications first, then Evaluated by score, then closed. Refreshed by \`node scripts/applied-view.mjs\` and by the daily run._`,
  '',
  `**${rows.length} rows:** ${counts.join(' · ')}`,
  '',
  ...sections,
];
const target = join(outDir, 'applied.md');
writeFileSync(target, `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`);
console.log(target);
