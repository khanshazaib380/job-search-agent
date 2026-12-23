#!/usr/bin/env node
// Title class (added 2026-12-18, from the bottleneck review of 80 scored reports):
//   GOOD    = title names back-end / Node.js / TypeScript / NestJS, or is a working-student role that is also software.
//             31 evaluated, 8 reached 3.8+, 7 reached 4.0+.
//   GENERIC = every other title ("Software Engineer", "Developer", ...). 49 evaluated, 0 reached 3.8+.
// prioritize-queue.mjs sorts GOOD first; daily-run.sh limits GENERIC evaluations per day (GENERIC_CAP, default 10).
//   node scripts/title-class.mjs --good-waiting     prints how many waiting queue rows are GOOD
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GOOD_RE = /(back[\s-]?end|node\.?js|nodejs|typescript|nestjs)/i;
const STUDENT_RE = /(working student|werkstudent|student)/i;
const SOFT_RE = /(software|entwickl|develop|engineer|programm|\bapi\b|\bit\b|database|machine learning|agentic)/i;
// Maintenance / manufacturing roles that say "Backend" in the semiconductor sense, not software (2026-12-23).
const NOT_SOFTWARE_RE = /(instandhalt|fertigungsbereich)/i;
export const isGoodTitle = (title = '') => !NOT_SOFTWARE_RE.test(title) && (GOOD_RE.test(title) || (STUDENT_RE.test(title) && SOFT_RE.test(title)));

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--good-waiting')) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const rd = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
  const titles = new Map();
  for (const l of rd(join(root, 'my-data/data/pipeline.md')).split('\n')) {
    const m = l.match(/^- \[ \] (.+)$/); if (!m) continue;
    const c = m[1].split(' | ').map((s) => s.trim()); titles.set(c[0], c[2] || '');
  }
  const done = new Set(rd(join(root, 'engine/batch/batch-state.tsv')).split('\n').slice(1).map((l) => l.split('\t')[1]).filter(Boolean));
  let good = 0, all = 0;
  for (const l of rd(join(root, 'engine/batch/batch-input.tsv')).split('\n')) {
    if (!l.trim() || l.startsWith('#') || l.startsWith('id\t')) continue;
    const u = l.split('\t')[1]; if (done.has(u)) continue;
    all++; if (isGoodTitle(titles.get(u) || '')) good++;
  }
  console.log(good);
  if (process.argv.includes('--verbose')) console.error(`${good} good of ${all} waiting`);
}
