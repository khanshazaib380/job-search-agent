#!/usr/bin/env node
// Learn from discards (added 2026-12-18). Zero network, zero model use, changes NOTHING by itself.
// Looks at every scored report: words in titles that appear in 3+ evaluations that all scored under 3.8 (and in no
// keeper), plus the most common reason lines in screen.log. Writes my-data/data/discard-lessons.md for you to review.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEEP = Number(process.env.EVAL_MIN_SCORE || 3.8), MIN = Number(process.env.LESSON_MIN || 3);
const rd = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const STOP = new Set('the and for with from der die das und mit für engineer developer software entwickler m w d f all genders de en of in at to a an new senior junior working student werkstudent remote hybrid'.split(' '));
const rows = [];
const dir = join(root, 'my-data/reports');
for (const f of readdirSync(dir)) {
  if (!f.endsWith('.md')) continue;
  const t = rd(join(dir, f)).slice(0, 1500);
  const title = ((/^# Evaluation:\s*(.+)$/m.exec(t) || [])[1] || '').split(/\s[—-]\s/).slice(1).join(' ') || '';
  const s = parseFloat((/\*\*Score:\*\*\s*([\d.]+)/.exec(t) || [])[1]);
  if (title && !Number.isNaN(s)) rows.push({ title: title.toLowerCase(), s, f });
}
const words = (t) => [...new Set(t.replace(/[^\p{L}\p{N}+#.\s/-]/gu, ' ').split(/[\s/]+/).filter((w) => w.length > 2 && !STOP.has(w)))];
const stat = new Map();
for (const r of rows) for (const w of words(r.title)) { const o = stat.get(w) ?? { n: 0, keep: 0, sum: 0 }; o.n++; o.sum += r.s; if (r.s >= KEEP) o.keep++; stat.set(w, o); }
const bad = [...stat].filter(([, o]) => o.n >= MIN && o.keep === 0).sort((a, b) => b[1].n - a[1].n || a[1].sum / a[1].n - b[1].sum / b[1].n);
const good = [...stat].filter(([, o]) => o.n >= 2 && o.keep / o.n >= 0.5).sort((a, b) => b[1].keep - a[1].keep);
const reasons = new Map();
for (const l of rd(join(root, 'my-data/data/screen.log')).split('\n')) {
  const m = /\t(title|stack|years|permit|age|dup)[:\t ]/.exec(l) || /(stack|years|permit|title|age|dup)/.exec(l); if (m) reasons.set(m[1], (reasons.get(m[1]) || 0) + 1);
}
const out = [`# Lessons from discards (${rows.length} scored reports, keeper = ${KEEP}+)`, '', 'Suggestions only. Nothing was changed. To act: add a word to `title_filter.negative` in `my-data/portals.yml`, or tell me which to add.', '',
  `## Title words in ${MIN}+ evaluations and 0 keepers`, '', '| Word | Evaluated | Avg score |', '|---|---|---|',
  ...bad.slice(0, 25).map(([w, o]) => `| ${w} | ${o.n} | ${(o.sum / o.n).toFixed(2)} |`), '',
  '## Title words where half or more reached the keeper bar (keep scanning for these)', '', '| Word | Keepers / evaluated |', '|---|---|',
  ...good.slice(0, 15).map(([w, o]) => `| ${w} | ${o.keep}/${o.n} |`), '',
  '## What the free screen removed so far', '', ...[...reasons].sort((a, b) => b[1] - a[1]).map(([k, n]) => `- ${k}: ${n}`), ''];
writeFileSync(join(root, 'my-data/data/discard-lessons.md'), out.join('\n'));
console.log(out.slice(0, 40).join('\n'));
