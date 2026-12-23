#!/usr/bin/env node
// check-cover.mjs — the cover letter rules, checked by a script instead of by memory.
//   node scripts/cover/check-cover.mjs --payload letter-payload.json     a generate-cover-letter payload
//   node scripts/cover/check-cover.mjs --prep my-data/output/prep/123.md   the "Cover letter" section of a prep file
//   node scripts/cover/check-cover.mjs --prep-dir my-data/output/prep       every prep file (used by the daily run)
// Counted words: the salutation and every paragraph (not the address block, subject line, "Kind regards",
// name or Enclosures line). Limit 250 (modes/_custom.md, "Cover letters"). Exit 1 if any letter fails.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const LIMIT = 250;
const words = (t) => (String(t).match(/[\p{L}\p{N}][\p{L}\p{N}'’.,%/–-]*/gu) || []).length;

export function checkText(paragraphs, greeting = '') {
  const all = [greeting, ...paragraphs].filter(Boolean);
  const problems = [];
  const count = all.reduce((n, t) => n + words(t), 0);
  if (count > LIMIT) problems.push(`${count} words (limit ${LIMIT})`);
  if (paragraphs.length < 5 || paragraphs.length > 6) problems.push(`${paragraphs.length} paragraphs (the template has 6)`);
  const text = all.join('\n');
  if (/[—]/.test(text)) problems.push('contains an em dash');
  if (/!/.test(text)) problems.push('contains an exclamation mark');
  if (/^\s*[-*•]\s/m.test(text)) problems.push('contains a bullet');
  if (/\b(delve|leverage|passionate about|cutting-edge|synerg|I am thrilled|excited to announce)\b/i.test(text)) problems.push('contains stock AI-style wording');
  if (/Dear (Sir|Madam)|To whom it may concern/i.test(text)) problems.push('generic salutation');
  return { count, problems };
}

export function fromPayload(p) {
  const l = p.letter ?? {};
  const paras = [l.opening, l.profile_intro, l.problems_section, l.closing, l.language_closing, ...(l.footnotes ?? []).map((f) => (typeof f === 'string' ? f : f.text))].filter(Boolean);
  return checkText(paras, l.greeting);
}

export function fromPrep(md) {
  const m = md.match(/Dear [^\n]*,?\n([\s\S]*?)\n\s*\**Kind regards/i);
  if (!m) return { count: 0, problems: ['no cover letter found (no "Dear ... Kind regards" block)'] };
  const greeting = md.match(/Dear [^\n]*/i)[0];
  const paras = m[1].split(/\n\s*\n/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return checkText(paras, greeting);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), v = (n) => a[a.indexOf(n) + 1];
  let bad = 0;
  const show = (name, r) => { const ok = !r.problems.length; if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${r.count} words${ok ? '' : ' — ' + r.problems.join('; ')}`); };
  if (a.includes('--payload')) show(v('--payload'), fromPayload(JSON.parse(readFileSync(v('--payload'), 'utf8'))));
  else if (a.includes('--prep')) show(v('--prep'), fromPrep(readFileSync(v('--prep'), 'utf8')));
  else if (a.includes('--prep-dir')) for (const f of readdirSync(v('--prep-dir')).filter((x) => /^\d+\.md$/.test(x) && (!a.includes('--newer-than') || statSync(join(v('--prep-dir'), x)).mtimeMs > statSync(v('--newer-than')).mtimeMs)).sort()) show(f, fromPrep(readFileSync(join(v('--prep-dir'), f), 'utf8')));
  else { console.error('usage: check-cover.mjs --payload FILE | --prep FILE | --prep-dir DIR'); process.exit(2); }
  process.exit(bad ? 1 : 0);
}
