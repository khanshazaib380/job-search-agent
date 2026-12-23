#!/usr/bin/env node
// Keeper rate per scan source (added 2026-12-18). Zero network, zero model use.
// A "keeper" is an evaluation scored >= 3.8. Sources: reports/*.md (score + URL) and batch-state.tsv (scored rows),
// the portal of a URL comes from data/scan-history.tsv. Held (needs_confirmation) and failed rows count as tried
// with no keeper, because they used an evaluation slot.
// Writes my-data/data/source-stats.json, read by prioritize-queue.mjs. Run: node scripts/source-stats.mjs [--print]
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = join(root, 'my-data/data');
const KEEP = Number(process.env.EVAL_MIN_SCORE || 3.8);
const rd = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');

const portalOf = new Map();
for (const l of rd(join(data, 'scan-history.tsv')).split('\n').slice(1)) { const c = l.split('\t'); if (c[0]) portalOf.set(c[0], c[2]); }
const tried = new Map(); // url -> score|null
for (const l of rd(join(root, 'engine/batch/batch-state.tsv')).split('\n').slice(1)) {
  const c = l.split('\t'); if (!c[1] || c[2] === 'pending') continue;
  const sc = parseFloat(c[6]); tried.set(c[1], Number.isNaN(sc) ? null : sc);
}
const repDir = join(root, 'my-data/reports');
for (const f of existsSync(repDir) ? readdirSync(repDir) : []) {
  if (!f.endsWith('.md')) continue;
  const t = rd(join(repDir, f)).slice(0, 1500);
  const u = (/\*\*URL:\*\*\s*(\S+)/.exec(t) || [])[1]; const s = parseFloat((/\*\*Score:\*\*\s*([\d.]+)/.exec(t) || [])[1]);
  if (u && !Number.isNaN(s) && !tried.has(u)) tried.set(u, s);
}
const agg = {};
for (const [u, s] of tried) {
  const p = portalOf.get(u); if (!p) continue;
  const o = (agg[p] ??= { tried: 0, keepers: 0 });
  o.tried++; if (s !== null && s >= KEEP) o.keepers++;
}
// penalty for the sorter: needs >= 5 tries so one bad day does not condemn a source
for (const [p, o] of Object.entries(agg)) {
  const rate = o.keepers / o.tried; o.rate = Number(rate.toFixed(2)); o.penalty = 0;
  if (o.tried >= 5) { if (o.keepers === 0) o.penalty = -5; else if (rate < 0.1) o.penalty = -4; else if (rate < 0.25) o.penalty = -2; }
  if (o.tried >= 3 && rate >= 0.4) o.penalty = 2;
}
writeFileSync(join(data, 'source-stats.json'), JSON.stringify({ generated: new Date().toISOString(), keep_at: KEEP, sources: agg }, null, 1));
if (process.argv.includes('--print')) {
  for (const [p, o] of Object.entries(agg).sort((a, b) => b[1].tried - a[1].tried)) console.log(p.padEnd(24), `${o.keepers}/${o.tried}`.padEnd(7), `rate ${o.rate}`.padEnd(10), `penalty ${o.penalty}`);
}
