#!/usr/bin/env node
// prioritize-queue.mjs — sorts the not-yet-evaluated jobs so the best-fitting, newest
// ones are evaluated first. Free (no Claude). Run by daily-run.sh after the queue sync.
//
// Ranking (higher first): +4 for a priority city (Chemnitz/Leipzig/Dresden by default), +3 working-student title (only if also a software/IT role; -4 if the title has no software/IT word, -3 for vehicle-hardware/business roles), +3 backend/Node/TypeScript/payments/
// platform/API/integration/full-stack title, -4 internship/Praktikum, then recency
// (+1 posted in the last 7 days, -1 older than 45 days, -2 older than 90 days);
// ties broken by newest posting.
//
//   node scripts/prioritize-queue.mjs [--dry-run]
//
// Only reorders rows that are still unprocessed. Rows already evaluated keep their place
// and nothing is removed. A backup goes to my-data/data/batch-input.tsv.bak.
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const inputFile = join(root, 'engine/batch/batch-input.tsv');
const stateFile = join(root, 'engine/batch/batch-state.tsv');
const pipelineFile = join(root, 'my-data/data/pipeline.md');
const dry = process.argv.includes('--dry-run');
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

if (!existsSync(inputFile)) { console.log('no batch-input.tsv yet; nothing to sort'); process.exit(0); }

// url -> { title, posted } from the pending list in pipeline.md
const info = new Map();
for (const line of read(pipelineFile).split('\n')) {
  const m = line.match(/^- \[ \] (.+)$/);
  if (!m) continue;
  const cells = m[1].split(' | ').map((s) => s.trim());
  const posted = (cells.find((c) => c.startsWith('posted:')) || '').replace('posted:', '').trim();
  info.set(cells[0], { title: cells[2] || '', posted, location: cells[3] || '' });
}

const processed = new Set(
  read(stateFile).split('\n').slice(1).map((l) => l.split('\t')[1]).filter(Boolean),
);

const lines = read(inputFile).split('\n');
const head = []; const done = []; const todo = [];
for (const line of lines) {
  if (!line.trim()) continue;
  if (line.startsWith('#') || line.startsWith('id\t')) { head.push(line); continue; }
  const url = line.split('\t')[1];
  (processed.has(url) ? done : todo).push(line);
}

const priority = new RegExp(process.env.PRIORITY_CITIES || 'chemnitz|leipzig|dresden', 'i');
const today = Date.now();
const score = (line) => {
  const [, url, , notes = ''] = line.split('\t');
  const meta = info.get(url) || {};
  const title = (meta.title || '').toLowerCase();
  const posted = meta.posted || (notes.match(/posted:\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
  let s = 0;
  // Priority regions (daily.conf: PRIORITY_CITIES). Everywhere else in Germany is still evaluated.
  if (priority.test(((meta.location || '') + ' ' + (meta.title || '')).toLowerCase())) s += 4;
  const soft = /software|entwickl|develop|engineer|programm|backend|back-end|frontend|full ?stack|node|typescript|platform|\bapi\b|\bit\b|devops|cloud|\bdata\b|\bqa\b|test automation/.test(title);
  const hardware = /fahrzeug|vehicle safety|airbag|manufactur|produktion|regulat|standards|mechan|elektro|exterieur|interior|cost engineering|einkauf|vertrieb|marketing|hr\b|finance/.test(title);
  // A working-student title only counts when it is also a software/IT role.
  if (soft && /working student|werkstudent|student/.test(title)) s += 3;
  if (/backend|back-end|node|typescript|payment|platform|\bapi\b|integration|full ?stack/.test(title)) s += 3;
  if (!soft) s -= 4;          // no software/IT word in the title
  if (hardware) s -= 3;       // vehicle hardware, manufacturing, business roles
  if (/praktik|intern(ship)?\b|pflicht/.test(title)) s -= 4;
  const ts = Date.parse(posted);
  let age = Number.isNaN(ts) ? null : (today - ts) / 864e5;
  if (age !== null) { if (age <= 7) s += 1; else if (age > 90) s -= 2; else if (age > 45) s -= 1; }
  return { s, ts: Number.isNaN(ts) ? 0 : ts, line };
};

const ranked = todo.map(score).sort((a, b) => b.s - a.s || b.ts - a.ts);
const tiers = {};
for (const r of ranked) tiers[r.s] = (tiers[r.s] || 0) + 1;
console.log(`queue: ${done.length} already evaluated, ${todo.length} waiting`);
console.log('waiting by rank score:', Object.entries(tiers).sort((a, b) => b[0] - a[0]).map(([k, v]) => `${k}:${v}`).join('  '));

if (!dry && todo.length) {
  copyFileSync(inputFile, join(root, 'my-data/data/batch-input.tsv.bak'));
  writeFileSync(inputFile, [...head, ...done, ...ranked.map((r) => r.line)].join('\n') + '\n');
  console.log('queue reordered');
}
