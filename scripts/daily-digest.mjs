#!/usr/bin/env node
// daily-digest.mjs — writes ONE review file: my-data/output/digest-YYYY-MM-DD.md
// Free (no Claude tokens). Read-only over your data except for that one file.
//   node scripts/daily-digest.mjs [--data <dir>] [--engine <dir>]
import { readFileSync, existsSync, readdirSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeCountryOf } from './country-of.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? resolve(process.argv[i + 1]) : dflt;
};
const data = arg('--data', resolve(here, '..', 'my-data'));
const engine = arg('--engine', resolve(here, '..', 'engine'));
const today = new Date().toISOString().slice(0, 10);

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const tsv = (p) => {
  const lines = read(p).split('\n').filter(Boolean);
  if (lines.length < 2) return [];
  const head = lines[0].split('\t');
  return lines.slice(1).map((l) => {
    const c = l.split('\t');
    return Object.fromEntries(head.map((h, i) => [h, c[i] ?? '']));
  });
};
const pad3 = (n) => String(n).replace(/\D/g, '').padStart(3, '0');
const ls = (d) => (existsSync(d) ? readdirSync(d) : []);

// ---- tracker -------------------------------------------------------------
const rows = read(join(data, 'data/applications.md'))
  .split('\n')
  .filter((l) => /^\|\s*\d+\s*\|/.test(l))
  .map((l) => {
    const c = l.split('|').map((s) => s.trim());
    return { num: pad3(c[1]), date: c[2], company: c[3], role: c[4], score: c[5], status: c[6] };
  });
const scoreOf = (r) => parseFloat(r.score) || 0;
const st = (r) => r.status.toLowerCase();

const outputFiles = ls(join(data, 'output'));
const prepFiles = ls(join(data, 'output/prep'));
const cvOf = (num) => outputFiles.find((f) => f.startsWith(`${num}-`) && f.includes('-cv-') && f.endsWith('.pdf'));
const prepOf = (num) => prepFiles.find((f) => f === `${num}.md`);

const countryOf = await makeCountryOf(data);
const reportFiles = ls(join(data, 'reports'));
// How to apply: the report's URL, or for a saved LinkedIn text the Apply line in that file.
function applyOf(num) {
  const file = reportFiles.find((f) => f.startsWith(`${num}-`) && f.endsWith('.md'));
  let url = (file ? read(join(data, 'reports', file)) : '').match(/^\*\*URL:\*\*\s*(\S+)/m)?.[1] ?? '';
  let kind = '';
  if (url.startsWith('local:')) {
    const jd = read(join(data, url.slice(6)));
    const marked = jd.match(/^\*\*Apply:\*\*\s*(\S+)\s+(https:\/\/\S+)/m);
    const older = jd.match(/^\*\*Employer apply link \(unchecked\):\*\*\s*(https:\/\/\S+)/m)?.[1];
    [kind, url] = marked ? [marked[1], marked[2]] : older ? ['external', older] : ['linkedin', jd.match(/^\*\*URL:\*\*\s*(https:\/\/\S+)/m)?.[1] ?? ''];
  }
  if (!url.startsWith('https://') || /[|\s<>()]/.test(url)) return { link: '—', url: '', easy: false };
  const label = kind === 'easy-apply' ? 'Easy Apply' : /linkedin\.com/.test(url) ? 'LinkedIn' : 'employer';
  return { link: `[${label}](${url})`, url, easy: kind === 'easy-apply' };
}

// ---- scan + pipeline + batch ---------------------------------------------
const runs = tsv(join(data, 'data/scan-runs.tsv'));
const lastRun = runs[runs.length - 1];
const pending = (read(join(data, 'data/pipeline.md')).match(/^- \[ \]/gm) || []).length;
const batch = tsv(join(engine, 'batch/batch-state.tsv'));
const batchToday = batch.filter((b) => (b.completed_at || b.started_at || '').startsWith(today));
const count = (rs, s) => rs.filter((b) => b.status === s).length;
const failed = batch.filter((b) => ['failed', 'needs_confirmation', 'paused'].includes(b.status));

// ---- sections -------------------------------------------------------------
const minScore = parseFloat((read(join(data, 'config/daily.conf')).match(/^EVAL_MIN_SCORE=([\d.]+)/m) || [])[1]) || 3.8;
const evaluated = rows.filter((r) => st(r) === 'evaluated');
let ready = evaluated.filter((r) => scoreOf(r) >= minScore).sort((a, b) => scoreOf(b) - scoreOf(a));
const belowCutoff = evaluated.length - ready.length;
const applied = rows.filter((r) => st(r) === 'applied');
const replied = rows.filter((r) => ['responded', 'interview', 'offer', 'rejected'].includes(st(r)));
const sentTotal = applied.length + replied.length;
const followupFile = join(data, `output/followup-drafts-${today}.md`);

const days = (d) => Math.max(0, Math.round((Date.parse(today) - Date.parse(d)) / 864e5)) || 0;
const evalOnly = process.env.DIGEST_EVAL_ONLY === '1';
const out = [];
out.push(`# Daily digest — ${today}`, '');
out.push(`**${ready.length} jobs ready to review (score ${minScore}+).** ${evalOnly ? 'Evaluation only: no CVs or drafts were made yet (run `./jobs daily --tailor-only` to make them).' : 'Open each report + CV + prep file, edit, then submit yourself.'}`, '');

// Germany first, then best score.
ready = ready.map((r) => ({ ...r, country: countryOf(r.num), apply: applyOf(r.num) }))
  .sort((a, b) => b.country.includes('Germany') - a.country.includes('Germany') || scoreOf(b) - scoreOf(a));
out.push('## Ready for review (Germany first, then best score)', '');
if (!ready.length) out.push('_Nothing waiting._', '');
else {
  out.push('| # | Score | Country | Company | Role | Apply | CV | Prep (cover/answers/outreach) | Report |', '|---|---|---|---|---|---|---|---|---|');
  for (const r of ready.slice(0, 15)) {
    out.push(
      `| ${r.num} | ${r.score} | ${r.country} | ${r.company} | ${r.role} | ${r.apply.link} | ${cvOf(r.num) ? 'output/' + cvOf(r.num) : '—'} | ${prepOf(r.num) ? 'output/prep/' + prepOf(r.num) : '—'} | reports/${r.num}-*.md |`,
    );
  }
  if (ready.length > 15) out.push(``, `_+${ready.length - 15} more in the tracker._`);
  if (belowCutoff) out.push(`_${belowCutoff} more evaluated jobs scored under ${minScore} and are hidden (see the tracker)._`, '');
  out.push('');
}

const easy = ready.filter((r) => r.apply.easy);
if (easy.length) {
  out.push('## Easy Apply on LinkedIn (you apply while signed in)', '');
  for (const r of easy) out.push(`- #${r.num} ${r.company} (${r.country}), ${r.role}, ${r.score}: ${r.apply.url} | CV: ${cvOf(r.num) ? 'output/' + cvOf(r.num) : 'not made yet'}`);
  out.push('', '_Upload the CV, paste the answers from the prep file, answer the work-permit question truthfully, submit, then tell Claude "submitted"._', '');
}

// Europe (only when postings outside Germany are indexed; a Germany-only digest is unchanged).
try {
  const { readFileSync: rf, existsSync: ex } = await import('node:fs');
  const idxFile = join(data, 'data/europe-index.tsv');
  if (ex(idxFile)) {
    const { europeSection } = await import('./europe/digest-section.mjs');
    out.push(...europeSection(tsv(idxFile)));
  }
} catch (e) { out.push(`_Europe section unavailable: ${String(e.message).slice(0, 120)}_`, ''); }

out.push('## Applied, waiting', '');
if (!applied.length) out.push('_None._', '');
else {
  for (const r of applied) out.push(`- #${r.num} ${r.company} — ${r.role} — ${countryOf(r.num)} — applied ${r.date} (${days(r.date)} d ago)${days(r.date) >= 7 ? ' → follow-up due' : ''}`);
  out.push('');
}
out.push(existsSync(followupFile) ? `Follow-up drafts: output/followup-drafts-${today}.md` : 'Follow-up drafts: none today (sweep runs Mon/Thu).', '');

out.push('## Funnel', '');
if (lastRun) {
  out.push(`- Last scan (${lastRun.timestamp.slice(0, 10)}): found ${lastRun.found}, dropped by title ${lastRun.filtered_title}, by location ${lastRun.filtered_location}, duplicates ${lastRun.dupes}, **added ${lastRun.new_added}**`);
} else out.push('- Last scan: [no data]');
out.push(`- Pending queue: ${pending}`);
out.push(`- Evaluated today by the batch: ${count(batchToday, 'completed')} kept, ${count(batchToday, 'skipped')} skipped (low score or dead posting)`);
out.push(`- Applied so far: ${sentTotal}; replies: ${sentTotal ? replied.length + ' (' + Math.round((100 * replied.length) / sentTotal) + '%)' : '[no data]'}`);
out.push('');

if (failed.length) {
  out.push('## Needs attention', '');
  for (const b of failed.slice(0, 8)) out.push(`- batch #${b.id} ${b.status}: ${(b.error || '').slice(0, 100) || 'see my-data/data/daily-run.log'}`);
  out.push('');
}
const noPdf = evalOnly ? [] : ready.filter((r) => scoreOf(r) >= 4.0 && !cvOf(r.num));
if (noPdf.length) out.push(`Missing CV PDF for: ${noPdf.map((r) => '#' + r.num).join(', ')} — see my-data/data/daily-run.log`, '');

const file = join(data, `output/digest-${today}.md`);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, out.join('\n') + '\n');
copyFileSync(file, join(data, 'output/digest-latest.md'));
console.log(file);
