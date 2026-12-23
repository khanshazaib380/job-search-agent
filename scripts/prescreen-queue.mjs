#!/usr/bin/env node
// prescreen-queue.mjs — free German-requirement check, run BEFORE Claude evaluates a job.
// Downloads each waiting posting, and skips it when it clearly requires German.
// Uses no Claude tokens. Every skip is logged with the matched phrase.
//
//   node scripts/prescreen-queue.mjs            screen the waiting queue (first --max rows, default 80)
//   node scripts/prescreen-queue.mjs --test     only test the detector on my-data/jds/*.md (changes nothing)
//   node scripts/prescreen-queue.mjs --dry-run  screen, report, but change nothing
//
// A job is skipped when:  (a) the text says German is required/fluent/C1/native etc.
//                         (b) the posting itself is written in German.
// A job is KEPT (flagged german-risk) when it asks only for plain "good German".
// A job is KEPT when the German mention is soft ("is a plus", "von Vorteil"), when it says
// no German is needed, or when the page could not be read (unknown -> Claude decides).
import { readFileSync, writeFileSync, existsSync, readdirSync, appendFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { detectLanguages } from './europe/signals.mjs';
import { loadEurope } from './europe/lib.mjs';
import { DEFAULT_USER_AGENT } from '../engine/user-agent.mjs';
import { fetchJdFromPage } from '../engine/lib/jd-page-fetch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const data = join(root, 'my-data');
const inputFile = join(root, 'engine/batch/batch-input.tsv');
const stateFile = join(root, 'engine/batch/batch-state.tsv');
const pipelineFile = join(data, 'data/pipeline.md');
const logFile = join(data, 'data/prescreen.log');
const cacheDir = join(data, 'data/cache/prescreen');
const args = process.argv.slice(2);
const TEST = args.includes('--test');
const DRY = args.includes('--dry-run');
const maxRows = Number(args[args.indexOf('--max') + 1]) || 80;
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

// ---- detector --------------------------------------------------------------
const HARD = [
  // German text
  /flie(ß|ss)end(es|e|er)?\s+deutsch/, /deutsch\s*\(?\s*(flie(ß|ss)end|verhandlungssicher|c1|c2|muttersprach)/,
  /verhandlungssicher(e|es|en)?\s+deutsch/, /deutsch\s+auf\s+(c1|c2|muttersprach)/,
  /(sehr gute|exzellente|ausgezeichnete|fundierte|verhandlungssichere|flie(ß|ss)ende)\s+deutschkenntnisse/,
  /deutschkenntnisse\s+(auf|ab|mindestens|in wort)/, /deutsch\s+(in wort und schrift|als muttersprache)/,
  /(beherrschst|beherrschen)\s+(du\s+)?(sie\s+)?(die\s+)?deutsch/,
  // English text
  /(fluent|proficient|native|business[- ]level|excellent|very good|strong|professional|advanced|solid)\s+(level of\s+)?(written and spoken\s+|spoken and written\s+)?(command of\s+)?german/,
  /german\s+(language\s+)?(skills?\s+)?(\(?\s*)?(c1|c2|b2\+?|fluent|native|required|mandatory|proficiency)/,
  /(fluency|proficiency)\s+in\s+german/, /german\s+is\s+(a\s+)?(must|requirement|required|mandatory)/,
  /(speak|speaking|write|communicate)\s+(and\s+write\s+)?(fluent\s+)?german/, /german[- ]speaking/,
];
// Middle tier (my house rule, my-data/modes/_custom.md): plain "good German" next to English is
// KEPT and flagged "german-risk" so Claude evaluates it at lower priority. "very good", "fluent",
// C1+, native and German-written postings above stay skipped.
const MID = /\b(gute[nr]?\s+deutschkenntnisse|good\s+(knowledge of\s+|command of\s+|level of\s+)?(written and spoken\s+|spoken and written\s+)?german)/;
const SOFT = /(is a plus|are a plus|a plus|nice to have|nice-to-have|advantage|advantageous|beneficial|desirable|preferred|von vorteil|wünschenswert|wuenschenswert|ist ein plus|optional|not required|no german|without german|kein deutsch|keine deutschkenntnisse|englisch reicht)/;
const NO_GERMAN = /(no german (is )?(required|needed|necessary)|german (is )?not (required|needed|necessary)|without (knowing )?german|kein(e)? deutsch(kenntnisse)? (erforderlich|nötig|notwendig)|working language is english|english[- ]speaking (team|environment)|company language is english)/;

const DE_WORDS = /\b(und|der|die|das|mit|für|sie|wir|ihre|deine|dein|bei|oder|eine|einen|auch|von|zu|im|ist)\b/g;
const EN_WORDS = /\b(and|the|with|you|your|we|our|for|are|will|have|this|that|of|to|in|is)\b/g;

// Other languages (Dutch, French, Swedish, ...): skip only when the posting REQUIRES one you do not have.
// "Plus", "not required" and a bare mention are kept, same as for German. Your levels: europe.yml -> candidate.languages.
let MY_LANGS = { en: 'fluent' };
try { MY_LANGS = loadEurope().candidate?.languages ?? MY_LANGS; } catch { /* europe.yml missing: only the German rules apply */ }
const OK_LEVELS = new Set(['fluent', 'native', 'c1', 'c2', 'b2']);
function otherLanguageRequired(textRaw) {
  for (const l of detectLanguages(textRaw)) {
    if (l.lang === 'de' || l.level !== 'required') continue;
    if (OK_LEVELS.has(String(MY_LANGS[l.lang] ?? '').toLowerCase())) continue;
    return { verdict: 'skip', reason: `${l.lang.toUpperCase()} language required: "${l.quote.slice(0, 80)}"` };
  }
  return null;
}

export function screen(textRaw) {
  const v = screenGerman(textRaw);
  if (v.verdict !== 'keep') return v;
  return otherLanguageRequired(textRaw) ?? v;
}

function screenGerman(textRaw) {
  const text = textRaw.toLowerCase().replace(/\s+/g, ' ');
  const words = text.split(' ').length;
  if (words < 80) return { verdict: 'unknown', reason: `too little text (${words} words)` };
  if (NO_GERMAN.test(text)) return { verdict: 'keep', reason: 'says no German needed' };
  for (const re of HARD) {
    const g = new RegExp(re.source, 'g');
    let m;
    while ((m = g.exec(text))) {
      const win = text.slice(Math.max(0, m.index - 70), m.index + m[0].length + 70);
      if (!SOFT.test(win)) return { verdict: 'skip', reason: `German required: "${m[0].slice(0, 60)}"` };
    }
  }
  const de = (text.match(DE_WORDS) || []).length, en = (text.match(EN_WORDS) || []).length;
  if (de >= 15 && de > 1.5 * en) return { verdict: 'skip', reason: `posting written in German (${de} German vs ${en} English words)` };
  if (MID.test(text)) return { verdict: 'keep', reason: 'german-risk: "good German" asked, English also needed' };
  return { verdict: 'keep', reason: 'no German requirement found' };
}

const strip = (html) => html
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&amp;|&#\d+;|&[a-z]+;/g, ' ').replace(/\s+/g, ' ');

async function getText(url) {
  if (url.startsWith('local:')) return read(join(data, url.slice(6)));
  const key = createHash('sha1').update(url).digest('hex');
  const f = join(cacheDir, key + '.txt');
  // A cached page under 80 words is a JS shell or a block page, not a JD: fetch it again with the better path.
  if (existsSync(f)) { const c = read(f); if (c.split(' ').length >= 80) return c; }
  try {
    // The project's shared UA, the one the batch runner uses. A hand-made UA got HTTP 403 from
    // welcometothejungle.com (64 of the queue's unreadable postings); this one gets 200.
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': DEFAULT_USER_AGENT } });
    if (!res.ok) return '';
    let text = strip(await res.text());
    // JS-rendered boards (Ashby, some BambooHR) strip down to a shell. Their JD is in the page's
    // JSON-LD / embedded data, so use the runner's own extractor (no model, no extra request beyond one GET).
    if (text.split(' ').length < 80) {
      const jd = await fetchJdFromPage(url).catch(() => null);
      if (jd?.text && !jd.closed && jd.text.split(/\s+/).length > text.split(' ').length) text = jd.text;
    }
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(f, text);
    return text;
  } catch { return ''; }
}

// ---- test mode: run the detector on saved JDs and compare with report scores
if (TEST) {
  // Re-check every job Claude already scored (pages are downloaded for free) and compare.
  const rows = [];
  for (const l of read(stateFile).split('\n').slice(1)) {
    const c = l.split('\t'); const sc = parseFloat(c[6]);
    if (c[1] && !Number.isNaN(sc)) rows.push({ url: c[1], sc });
  }
  const rep = join(data, 'reports');
  for (const f of existsSync(rep) ? readdirSync(rep).filter((x) => x.endsWith('.md')) : []) {
    const t = read(join(rep, f));
    const u = (t.match(/\*\*URL:\*\*\s*(\S+)/) || [])[1];
    const sc = parseFloat((t.match(/\*\*Score:\*\*\s*([\d.]+)/) || [])[1]);
    if (u && !Number.isNaN(sc) && !rows.some((r) => r.url === u)) rows.push({ url: u, sc });
  }
  const q = [...rows]; const res = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (q.length) { const r = q.shift(); res.push({ ...r, ...screen(await getText(r.url)) }); }
  }));
  const by = (v) => res.filter((x) => x.verdict === v);
  const good = (x) => x.sc >= 3.8;
  console.log(`jobs Claude already scored: ${res.length}`);
  for (const v of ['skip', 'keep', 'unknown']) {
    const a = by(v);
    console.log(`${v.padEnd(8)} ${String(a.length).padStart(3)} jobs   avg Claude score ${(a.reduce((t, x) => t + x.sc, 0) / (a.length || 1)).toFixed(2)}   scored 3.8+: ${a.filter(good).length}`);
  }
  const wrong = by('skip').filter(good);
  console.log(`\nWRONGLY SKIPPED (Claude gave 3.8+): ${wrong.length}`);
  for (const w of wrong) console.log(`  score ${w.sc}  ${w.reason}`);
  const missed = by('keep').filter((x) => x.sc < 3.0).length;
  console.log(`kept but Claude scored under 3.0 (wasted evaluations the check did not catch): ${missed}`);
  process.exit(0);
}

// ---- live mode ---------------------------------------------------------------
if (!existsSync(inputFile)) { console.log('no queue yet; nothing to screen'); process.exit(0); }
const processed = new Set(read(stateFile).split('\n').slice(1).map((l) => l.split('\t')[1]).filter(Boolean));
const lines = read(inputFile).split('\n').filter((l) => l.trim());
const head = lines.filter((l) => l.startsWith('#') || l.startsWith('id\t'));
const rows = lines.filter((l) => !(l.startsWith('#') || l.startsWith('id\t')));

// Postings outside Germany whose text states "no sponsorship" / "EU work authorization required" were flagged by
// scripts/europe/enrich.mjs. Skip them here, before Claude spends tokens on them. Germany rows are never skipped for this.
const europeBlock = new Map();
const countryOf = new Map(); // url (and apply url) -> country code, from the Europe index
{
  const lines = read(join(data, 'data/europe-index.tsv')).split('\n').filter(Boolean);
  const h = (lines[0] || '').split('\t');
  const [iu, ic, ifl, ia] = ['url', 'country', 'flags', 'apply_url'].map((k) => h.indexOf(k));
  for (const l of lines.slice(1)) {
    const c = l.split('\t');
    const m = /blocker:[a-z-]+/.exec(c[ifl] || '');
    if (iu >= 0 && m && c[ic] && c[ic] !== 'DE') europeBlock.set(c[iu], `permit: ${m[0].replace('blocker:', '')} stated in the posting`);
    if (iu >= 0 && c[ic]) { countryOf.set(c[iu], c[ic]); if (ia >= 0 && c[ia]) countryOf.set(c[ia], c[ic]); }
  }
}

// ---- title rules (free, no download) -----------------------------------------------
// House rules from my-data/modes/_custom.md: outside Germany only full-time roles (no intern / student / thesis
// titles), and roles at staff, lead or manager level are not my level. They run on the waiting queue by title.
// LIVE only when config/daily.conf has PRESCREEN_TITLE_RULES=on. With --dry-run they are always listed, never applied.
const STUDENT_TITLE = /\b(intern|interns|internship|working student|werkstudent(in)?|praktikum|praktikant(in)?|stagiaire|alternance|apprentissage|thesis|masterarbeit|hiwi|summer student|co-?op|estágio|estagio|prácticas|practicas|becario|tirocinio)\b|(?<![\w-])stage(?![\w-])/i;
const SENIOR_TITLE = /\b(staff|principal|distinguished|director|head of|vp|vice president|manager|chief)\b|\blead\b(?!\s+gen)/i;
const titleOf = new Map(); // url -> title, from the pending list
for (const l of read(pipelineFile).split('\n')) {
  const m = /^- \[ \] (\S+) \| ([^|]*) \| ([^|]*) \|/.exec(l);
  if (m) titleOf.set(m[1], { company: m[2].trim(), title: m[3].trim() });
}
function titleRule(url) {
  const t = titleOf.get(url)?.title;
  if (!t) return null;
  const country = countryOf.get(url);
  if (country && country !== 'DE' && STUDENT_TITLE.test(t)) return 'title: student/intern role outside Germany (full-time only there)';
  const m = SENIOR_TITLE.exec(t);
  return m ? `title: "${m[0].toLowerCase()}" level role` : null;
}
const TITLE_RULES_ON = /^PRESCREEN_TITLE_RULES\s*=\s*['"]?(on|1|yes|true)/im.test(read(join(data, 'config/daily.conf')));
const titleSkips = new Map(); // url -> reason, over every unprocessed row
for (const l of rows) {
  const url = l.split('\t')[1];
  if (processed.has(url)) continue;
  const r = titleRule(url);
  if (r) titleSkips.set(url, r);
}
if (DRY && titleSkips.size) {
  const out = [...titleSkips].map(([u, r]) => `${titleOf.get(u).company} | ${titleOf.get(u).title} | ${countryOf.get(u) ?? '?'} | ${r}`);
  writeFileSync(join(data, 'data/prescreen-title-preview.txt'), out.join('\n') + '\n');
  console.log(`title rules (${TITLE_RULES_ON ? 'ON' : 'OFF: preview only'}): would skip ${titleSkips.size} waiting jobs. Full list: my-data/data/prescreen-title-preview.txt`);
}
const waiting = rows.filter((l) => { const u = l.split('\t')[1]; return !processed.has(u) && !(TITLE_RULES_ON && titleSkips.has(u)); }).slice(0, maxRows);

const verdicts = new Map();
const queue = [...waiting];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const line = queue.shift();
    const url = line.split('\t')[1];
    let v = europeBlock.has(url) ? { verdict: 'skip', reason: europeBlock.get(url) } : screen(await getText(url));
    // welcometothejungle.com serves a bot-challenge page (HTTP 202), so the text can't be checked for free, and
    // only 2 of 36 of its jobs reached 3.8 (Dec 2026). Unreadable ones are skipped; readable ones are still screened.
    if (v.verdict === 'unknown' && /(^|\.)welcometothejungle\.com$/i.test(new URL(url).hostname)) {
      v = { verdict: 'skip', reason: 'unreadable welcometothejungle.com posting (bot-challenge page; low hit rate)' };
    }
    verdicts.set(line, v);
  }
}));

const tally = { skip: 0, keep: 0, unknown: 0 };
const skipUrls = new Set();
const skipReason = new Map();
mkdirSync(dirname(logFile), { recursive: true });
if (TITLE_RULES_ON) {
  for (const [u, r] of titleSkips) {
    skipUrls.add(u);
    skipReason.set(u, r);
    if (!DRY) appendFileSync(logFile, `${new Date().toISOString().slice(0, 10)}\t${u}\tskip\t${r}\n`);
  }
}
for (const [line, v] of verdicts) {
  tally[v.verdict]++;
  const url = line.split('\t')[1];
  if (v.verdict === 'skip') {
    skipUrls.add(url);
    skipReason.set(url, v.reason);
    if (!DRY) appendFileSync(logFile, `${new Date().toISOString().slice(0, 10)}\t${url}\tskip\t${v.reason}\n`);
  }
}
console.log(`prescreen: checked ${verdicts.size}: ${tally.skip} skipped (language/permit), ${tally.keep} kept, ${tally.unknown} unreadable (left for Claude)${TITLE_RULES_ON ? `; ${titleSkips.size} skipped by title` : ''}`);

if (!DRY && skipUrls.size) {
  copyFileSync(inputFile, join(data, 'data/batch-input.tsv.prescreen.bak'));
  writeFileSync(inputFile, [...head, ...rows.filter((l) => !skipUrls.has(l.split('\t')[1]))].join('\n') + '\n');
  // mark them done in the pending list so the queue sync never re-adds them
  let pipe = read(pipelineFile);
  for (const u of skipUrls) {
    const esc = u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pipe = pipe.replace(new RegExp(`^- \\[ \\] ${esc}( \\|.*)?$`, 'm'), `- [x] #-- | ${u} | skipped (prescreen: ${(skipReason.get(u) ?? 'German required').replace(/[|\n]/g, ' ')})`);
  }
  writeFileSync(pipelineFile, pipe);
}
