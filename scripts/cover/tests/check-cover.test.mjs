// Run: node --test scripts/cover/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkText, fromPayload, fromPrep, LIMIT } from '../check-cover.mjs';

const para = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const six = (n) => [para(n), para(n), para(n), para(n), para(n), para(n)];

test('a letter at the limit passes, one word over fails', () => {
  assert.equal(checkText(six(40), '').problems.length, 0);            // 240 words
  const over = checkText([para(42), para(42), para(42), para(42), para(42), para(42)], 'Dear Ms Neumann,');
  assert.ok(over.count > LIMIT);
  assert.match(over.problems[0], /limit 250/);
});

test('style rules: em dash, exclamation mark, bullet, stock wording, generic salutation', () => {
  const r = checkText(['Short text — with a dash!', '- a bullet', 'I am passionate about this', 'b', 'c', 'd'], 'Dear Sir or Madam,');
  const msg = r.problems.join(' | ');
  for (const w of ['em dash', 'exclamation', 'bullet', 'stock', 'generic salutation']) assert.match(msg, new RegExp(w));
});

test('payload and prep-file forms agree', () => {
  const p = { letter: { greeting: 'Dear Ms X,', opening: para(30), profile_intro: para(30), problems_section: para(30), closing: para(30), language_closing: para(30), footnotes: [para(30)] } };
  const a = fromPayload(p);
  const md = `## 1. Cover letter\n\nDear Ms X,\n\n${Array(6).fill(para(30)).join('\n\n')}\n\nKind regards\nShahzaib Khan\n`;
  const b = fromPrep(md);
  assert.equal(a.count, b.count);
  assert.deepEqual(a.problems, b.problems);
});

test('a prep file without a letter fails', () => {
  assert.match(fromPrep('## Answers\nnothing').problems[0], /no cover letter/);
});
