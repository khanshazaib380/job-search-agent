#!/usr/bin/env node
// prep-to-pdf.mjs — turns the cover letter in a prep file (my-data/output/prep/<num>.md) into a PDF.
//   node scripts/cover/prep-to-pdf.mjs 025 026 058      those report numbers
//   node scripts/cover/prep-to-pdf.mjs --all-new        every prep file without a cover PDF yet (skips Applied jobs)
// The letter must pass check-cover.mjs first (max 250 words etc.). Uses the engine's generate-cover-letter.mjs with
// the v2 template. It only writes a PDF; it never sends or submits anything. Zero tokens.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkText } from './check-cover.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = join(ROOT, 'my-data');
const ENGINE = join(ROOT, 'engine');
const NAME = (readFileSync(join(DATA, 'config', 'profile.yml'), 'utf8').match(/^\s*full_name:\s*["']?([^"'\n]+?)["']?\s*$/m) || [])[1];
if (!NAME) throw new Error('candidate.full_name missing in my-data/config/profile.yml');

const blocks = (md) => [...md.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1].trim());

export function parsePrep(md, today = new Date()) {
  const bl = blocks(md);
  const letterBlock = bl.find((b) => /^Dear [^\n]*/i.test(b) && /Kind regards/i.test(b));
  if (!letterBlock) throw new Error('no cover letter block (Dear ... Kind regards) found');
  const greeting = letterBlock.match(/^Dear [^\n]*/i)[0].trim();
  const body = letterBlock.slice(greeting.length).split(/\n\s*Kind regards/i)[0];
  const paras = body.split(/\n\s*\n/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const recip = (bl.find((b) => b !== letterBlock && !/^Dear /i.test(b) && !/^(Berlin|Hi )/i.test(b) && b.split('\n').length <= 6) || '').split('\n').map((s) => s.trim()).filter((s) => s && !/\[.*\]/.test(s));
  const dateM = md.match(/Date(?: line)?:?\s*`([^`]+)`/i);
  const date = dateM ? dateM[1] : `Berlin, ${today.getDate()} ${today.toLocaleString('en-GB', { month: 'long' })} ${today.getFullYear()}`;
  const subj = md.match(/Application for the position of ([^*\n`]+?)\**\s*(?:\n|$)/i);
  if (!subj) throw new Error('no subject line "Application for the position of ..." found');
  const workingStudent = /Pipeline A|working student/i.test(md.split('\n')[0] + (subj[1] || ''));
  return {
    candidate: { name: NAME, credentials: [workingStudent ? 'Working Student, Backend Development' : 'Backend Engineer · Node.js · TypeScript'] },
    letter: {
      recipient: { company: recip[0] || '', address_lines: recip.slice(1) },
      date,
      role_title: subj[1].trim(),
      greeting,
      opening: paras[0], profile_intro: paras[1], problems_section: paras[2], closing: paras[3], language_closing: paras[4],
      footnotes: paras.slice(5, 6),
    },
  };
}

function makePdf(num) {
  const f = join(DATA, 'output', 'prep', `${num}.md`);
  if (!existsSync(f)) throw new Error(`${f} does not exist`);
  const payload = parsePrep(readFileSync(f, 'utf8'));
  const l = payload.letter;
  const chk = checkText([l.opening, l.profile_intro, l.problems_section, l.closing, l.language_closing, ...l.footnotes].filter(Boolean), l.greeting);
  if (chk.problems.length) throw new Error(`cover letter fails the check: ${chk.problems.join('; ')} (not generated)`);
  const dir = mkdtempSync(join(tmpdir(), 'cover-payload-'));
  const pf = join(dir, `${num}.json`);
  writeFileSync(pf, JSON.stringify(payload, null, 2));
  const r = spawnSync('node', ['generate-cover-letter.mjs', '--payload', pf, '--report', String(num), '--format', 'a4', '--max-pages', '1'], { cwd: ENGINE, encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(((r.stdout || '') + (r.stderr || '')).trim().split('\n').slice(-4).join(' | '));
  return (r.stdout || '').trim().split('\n').slice(-1)[0];
}

function pending() {
  const dir = join(DATA, 'output', 'prep');
  const out = readdirSync(DATA + '/output');
  const applied = new Set((existsSync(join(DATA, 'data', 'applications.md')) ? readFileSync(join(DATA, 'data', 'applications.md'), 'utf8') : '').split('\n').filter((l) => /\bApplied\b/.test(l)).map((l) => (l.match(/\[(\d{3})\]\(/) || [])[1]).filter(Boolean));
  return readdirSync(dir).filter((x) => /^\d+\.md$/.test(x)).map((x) => x.slice(0, -3))
    .filter((n) => !applied.has(n.padStart(3, '0')) && !out.some((o) => o.startsWith(`${n}-`) && /-cover-.*\.pdf$/.test(o)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const nums = a.includes('--all-new') ? pending() : a.filter((x) => /^\d+$/.test(x));
  if (!nums.length) { console.log('no cover letters to render'); process.exit(0); }
  let bad = 0;
  for (const n of nums) {
    try { console.log(`OK   ${n}: ${makePdf(n)}`); } catch (e) { bad++; console.log(`FAIL ${n}: ${e.message}`); }
  }
  process.exit(bad ? 1 : 0);
}
