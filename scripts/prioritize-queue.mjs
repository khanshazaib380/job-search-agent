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
import { createHash } from 'node:crypto';
import { isGoodTitle } from './title-class.mjs';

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

// Postings outside Germany: scripts/europe/enrich.mjs wrote their match %, link type and flags. German rows are
// never touched by this, so the German order stays exactly as before.
const europe = new Map();
{
  const el = read(join(root, 'my-data/data/europe-index.tsv')).split('\n').filter(Boolean);
  const h = (el[0] || '').split('\t');
  for (const l of el.slice(1)) {
    const c = l.split('\t');
    const row = Object.fromEntries(h.map((k, i) => [k, c[i] ?? '']));
    if (row.url && row.country && row.country !== 'DE') europe.set(row.url, row);
  }
}

// LinkedIn jobs located in Germany go to the front (recorded by my-data/local/linkedin-lookup.mjs).
let germanLinkedIn = new Set();
try {
  germanLinkedIn = new Set(Object.entries(JSON.parse(read(join(root, 'my-data/data/linkedin-lookup.json'))).jobs).filter(([, j]) => j.german).map(([url]) => url));
} catch { /* no lookups yet */ }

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


// ---- stack fit (added 2026-12-18): favour Node.js/TypeScript, demote other stacks and cloud/infra roles ----
// Title is always checked. The posting text is checked too when prescreen-queue.mjs / screen-queue.mjs already
// downloaded the page (my-data/data/cache/prescreen); no network is used here. Offline pages get no text bonus.
const cacheDir = join(root, 'my-data/data/cache/prescreen');
const pageText = (url) => {
  const f = join(cacheDir, createHash('sha1').update(url).digest('hex') + '.txt');
  return existsSync(f) ? readFileSync(f, 'utf8').slice(0, 20000).toLowerCase() : '';
};
const NODE_RE = /\b(node\.?js|nodejs|typescript|nestjs|express\.js)\b/;
const OTHER_TITLE_RE = /\b(java|python|golang|kotlin|c\+\+|c#|\.net|php|symfony|laravel|drupal|wordpress|magento|django|flask|fastapi|spring boot|quarkus|asp\.net|blazor|ruby|rails|rust|scala|elixir|erlang|android|ios|swift)\b(?!\s*script)/;
const INFRA_TITLE_RE = /kubernetes|\bk8s\b|\bgcp\b|\baws\b|azure|devops|\bsre\b|site reliability|infrastructure|terraform|\bcloud (platform|engineer)|data platform|ml platform|machine learning/;
const stackFit = (url, title) => {
  let s = 0;
  const text = pageText(url);
  const nodeTitle = NODE_RE.test(title) || /javascript/.test(title);
  if (nodeTitle) s += 3;
  if (!nodeTitle && OTHER_TITLE_RE.test(title)) s -= 4;
  if (INFRA_TITLE_RE.test(title)) s -= 3;
  if (text) {
    const hasNode = NODE_RE.test(text);
    if (hasNode) s += 2;
    else if ((text.match(/\b(java|python|golang|kotlin|c\+\+|c#|php|ruby|rust|scala)\b(?!\s*script)/g) || []).length >= 3) s -= 2;
    if (!hasNode && (text.match(/\b(kubernetes|terraform|aws|gcp|azure)\b/g) || []).length >= 4) s -= 1;
  }
  return s;
};

// ---- source fit (added 2026-12-18): sources whose evaluations almost never reach 3.8 go later; strong ones earlier ----
// my-data/data/source-stats.json is written by scripts/source-stats.mjs (keepers / evaluations per scan portal, needs 5+ tries).
const sourceStats = (() => { try { return JSON.parse(readFileSync(join(root, 'my-data/data/source-stats.json'), 'utf8')).sources || {}; } catch { return {}; } })();
const portalOf = new Map();
try { for (const l of readFileSync(join(root, 'my-data/data/scan-history.tsv'), 'utf8').split('\n').slice(1)) { const c = l.split('\t'); if (c[0]) portalOf.set(c[0], c[2]); } } catch { /* no history yet */ }
const sourceFit = (url) => sourceStats[portalOf.get(url)]?.penalty ?? 0;

const CLASS_BONUS = Number(process.env.CLASS_BONUS ?? 20);
const GERMANY_BONUS = Number(process.env.GERMANY_BONUS ?? 6);
const GERMANY_RE = /(germany|deutschland|berlin|münchen|munich|hamburg|köln|cologne|frankfurt|stuttgart|düsseldorf|leipzig|dresden|chemnitz|nürnberg|nuremberg|hannover|bremen|bonn|karlsruhe|mannheim|essen|dortmund|darmstadt|potsdam|aachen|freiburg|heidelberg|jena|erlangen|augsburg)/i;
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
  // Germany bonus (added 2026-12-18; GERMANY_BONUS, default 6): roles in Germany need no new work permit for the student
  // job and are the home market. Postings outside Germany carry the Europe adjustments below instead.
  if (GERMANY_RE.test(meta.location || '')) s += GERMANY_BONUS;
  const soft = /software|entwickl|develop|engineer|programm|backend|back-end|frontend|full ?stack|node|typescript|platform|\bapi\b|\bit\b|devops|cloud|\bdata\b|\bqa\b|test automation/.test(title);
  const hardware = /fahrzeug|vehicle safety|airbag|manufactur|produktion|regulat|standards|mechan|elektro|exterieur|interior|cost engineering|einkauf|vertrieb|marketing|hr\b|finance/.test(title);
  // A working-student title only counts when it is also a software/IT role.
  if (soft && /working student|werkstudent|student/.test(title)) s += 3;
  if (/backend|back-end|node|typescript|payment|platform|\bapi\b|integration|full ?stack/.test(title)) s += 3;
  if (!soft) s -= 4;          // no software/IT word in the title
  if (hardware) s -= 3;       // vehicle hardware, manufacturing, business roles
  if (/praktik|intern(ship)?\b|pflicht/.test(title)) s -= 4;
  // QA / test roles are not backend engineering: demote (not remove; "Test Automation" is a positive word in portals.yml).
  if (/\b(qa|tester|test automation|quality assurance|sdet|test engineer)\b/.test(title) && !/back[\s-]?end/.test(title)) s -= 5;
  s += stackFit(url, title);
  s += sourceFit(url);
  // Title class (2026-12-18): back-end / Node / TypeScript / working-student titles first. In 80 scored reports they
  // gave 8 results of 3.8+; every other title gave 0 of 49. The bonus outweighs the Germany bonus on purpose.
  const good = isGoodTitle(meta.title || '');
  if (good) s += CLASS_BONUS;
  const eu = europe.get(url);
  if (eu) {
    // match % 0-100 -> 0..+4; direct employer link +1; aggregator -2; a stated permit blocker or a duplicate goes last
    s += Math.round(((Number(eu.match_pct) || 40) - 40) / 15);
    if (eu.link_type === 'employer-ats' || eu.link_type === 'employer-site') s += 1;
    if (eu.link_type === 'aggregator') s -= 2;
    if (/blocker:/.test(eu.flags)) s -= 10;
    if (eu.dup_of) s -= 10;
    if (/\bold\b/.test(eu.flags) || eu.freshness === 'old') s -= 2;
  }
  const ts = Date.parse(posted);
  let age = Number.isNaN(ts) ? null : (today - ts) / 864e5;
  if (age !== null) { if (age <= 7) s += 1; else if (age > 90) s -= 2; else if (age > 45) s -= 1; }
  return { s, ts: Number.isNaN(ts) ? 0 : ts, line, good };
};

// Good titles (back-end / Node / TypeScript / working student) ALWAYS come first (2026-12-19; set GOOD_FIRST=off for the
// old soft bonus). Inside each group the score decides, then the newest posting.
const GOOD_FIRST = (process.env.GOOD_FIRST || 'on') !== 'off';
const isGermanLinkedIn = (r) => r.good && germanLinkedIn.has(r.line.split('\t')[1]);
let ranked = todo.map(score).sort((a, b) => Number(isGermanLinkedIn(b)) - Number(isGermanLinkedIn(a)) || (GOOD_FIRST ? Number(b.good) - Number(a.good) : 0) || b.s - a.s || b.ts - a.ts);
// Per-company cap (added 2026-12-18; PER_COMPANY_CAP, default 2): after the third waiting job from one company, the
// rest go to the END of the queue (reordered, never removed). Without this a single employer can fill a day's slots.
{
  const cap = Number(process.env.PER_COMPANY_CAP) || 2;
  const companyOf = new Map();
  for (const line of read(pipelineFile).split('\n')) {
    const m = line.match(/^- \[ \] (\S+) \| ([^|]*) \|/);
    if (m) companyOf.set(m[1], m[2].toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  }
  const seen = new Map(); const front = []; const back = [];
  for (const r of ranked) {
    const co = companyOf.get(r.line.split('\t')[1]) || '';
    const n = co ? (seen.get(co) || 0) + 1 : 0;
    if (co) seen.set(co, n);
    (n > cap ? back : front).push(r);
  }
  ranked = [...front, ...back];
  if (back.length) console.log(`company cap ${cap}: ${back.length} waiting jobs moved to the end`);
}
const tiers = {};
for (const r of ranked) tiers[r.s] = (tiers[r.s] || 0) + 1;
console.log(`queue: ${done.length} already evaluated, ${todo.length} waiting`);
console.log('waiting by rank score:', Object.entries(tiers).sort((a, b) => b[0] - a[0]).map(([k, v]) => `${k}:${v}`).join('  '));

if (!dry && todo.length) {
  copyFileSync(inputFile, join(root, 'my-data/data/batch-input.tsv.bak'));
  writeFileSync(inputFile, [...head, ...done, ...ranked.map((r) => r.line)].join('\n') + '\n');
  console.log('queue reordered');
}
