#!/usr/bin/env node
// screen-queue.mjs: free quality screen for the waiting queue. No Claude tokens, no network in --test.
//
// It adds the rules prescreen-queue.mjs does not have (that script already screens German and other
// required languages, the Europe permit blockers and, when PRESCREEN_TITLE_RULES=on, student/staff titles):
//   title   level titles (senior, staff, principal, lead, PMTS...), QA, or full-stack/front-end without back-end
//   title   (older note) the title says full-stack or front-end and not back-end (user request 2026-12-18)
//   stack   the main language is Java, Python, Go, Kotlin, C++, C#/.NET, PHP, Ruby, Rust, Scala, Elixir
//           and the text never mentions Node.js, TypeScript or JavaScript  (house rule, _custom.md "morning")
//   years   the posting asks for 7 or more years of experience             (house rule, _custom.md "morning")
//   permit  outside Germany: "no sponsorship", "must already have the right to work", "EU citizens only"
//   age     posted more than max_posting_age_days ago (portals.yml, 21): the queue is pruned to match the scan
//   dup     the same company + title + city twice in the queue, or already in the tracker (added 2026-12-18)
//   cap     at most CAP_PER_COMPANY waiting jobs per company: the rest move to the END of the queue
//           (reordered, never removed)
//
//   node scripts/screen-queue.mjs --test            back-test the rules on jobs Claude already scored.
//                                                    Reads local reports; changes nothing.
//   node scripts/screen-queue.mjs                   dry run on the waiting queue: prints what would happen,
//                                                    writes my-data/data/screen-preview.txt, changes nothing
//   node scripts/screen-queue.mjs --apply           apply it (backup: my-data/data/batch-input.tsv.screen.bak)
//   --max N   screen at most N waiting rows (default 120)   --cap N   per-company cap (default 2)
//
// Not wired into daily-run.sh. Run --test first; apply only when "WRONGLY SKIPPED" is acceptable to you.

import { readFileSync, writeFileSync, existsSync, readdirSync, appendFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const data = join(root, 'my-data');
const inputFile = join(root, 'engine/batch/batch-input.tsv');
const stateFile = join(root, 'engine/batch/batch-state.tsv');
const pipelineFile = join(data, 'data/pipeline.md');
const logFile = join(data, 'data/screen.log');
const previewFile = join(data, 'data/screen-preview.txt');
const cacheDir = join(data, 'data/cache/prescreen'); // same page cache as prescreen-queue.mjs
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const num = (n, d) => { const i = args.indexOf(n); return i >= 0 && Number(args[i + 1]) > 0 ? Number(args[i + 1]) : d; };
const TEST = flag('--test'), APPLY = flag('--apply');
// Age limit: the scan's own max_posting_age_days from portals.yml (21 since 2026-12-18); --max-age N overrides it.
const portalsAge = Number((/^max_posting_age_days:\s*(\d+)/m.exec(readFileSync(join(data, 'portals.yml'), 'utf8')) || [])[1]);
const MAX_AGE = num('--max-age', portalsAge > 0 ? portalsAge : 21);
const MAX_ROWS = num('--max', 120), CAP = num('--cap', 2);
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

// ---- rules ----------------------------------------------------------------------------------------
const NODE_OK = /\b(node\.?js|nodejs|typescript|javascript|nestjs|express\.js)\b/i;
const OTHER_STACKS = [
  ['Java', /(\bjava\b(?!\s*script)|spring boot|spring cloud|spring framework|spring mvc|\bquarkus\b|\bmicronaut\b|\bhibernate\b|\bj2ee\b|\bjakarta ee\b|\bjee\b)/gi], ['Python', /\b(python|django|flask|fastapi|pyramid|tornado|celery)\b/gi], ['Go', /\b(golang|go developer|go engineer|go \()/gi],
  ['Kotlin', /\b(kotlin|ktor)\b/gi], ['C++', /(c\+\+|\bqt\b(?= (developer|engineer|framework|quick))|\bboost\b(?= c\+\+))/gi], ['C#/.NET', /(\bc#|\.net\b|\bdotnet\b|asp\.net|\bblazor\b|entity framework|\bxamarin\b|\bmaui\b)/gi], ['PHP', /\b(php|symfony|laravel|drupal|wordpress|codeigniter|cakephp|yii|magento|prestashop|zend|typo3|shopware)\b/gi],
  ['Ruby', /\b(ruby|rails|sinatra)\b/gi], ['Rust', /\b(rust|tokio|actix)\b/gi], ['Scala', /\b(scala|akka)\b/gi], ['Elixir', /\b(elixir|erlang)\b/gi],
];
function stackRule(title, text) {
  const all = `${title}\n${text}`;
  if (NODE_OK.test(all)) return null;
  let best = null;
  for (const [name, re] of OTHER_STACKS) {
    const inTitle = new RegExp(re.source, 'i').test(title);
    const n = (all.match(re) || []).length;
    if ((inTitle || n >= 3) && (!best || n > best.n)) best = { name, n, inTitle };
  }
  return best ? `stack: ${best.name} (${best.inTitle ? 'in title' : best.n + ' mentions'}), no Node.js/TypeScript/JavaScript mentioned` : null;
}

const YEARS = [
  /\b(?:at least|minimum(?: of)?|min\.?|over|more than)\s+(\d{1,2})\+?\s*(?:years|yrs)/gi,
  /\b(\d{1,2})\s*(?:\+|plus)\s*(?:years|yrs)/gi,
  /\b(\d{1,2})\s*(?:-|–|to)\s*\d{1,2}\s*(?:years|yrs)/gi,
  /\b(\d{1,2})\s*(?:years|yrs)\b[^.]{0,40}\b(?:experience|expérience|erfahrung)/gi,
];
// Aggregator pages (Jobicy, Welcome to the Jungle) scrape sidebars with OTHER postings. Cut the text at the first
// "related jobs"-style heading, and ignore matches whose context is about clearances or company history.
const SIDEBAR = /(related jobs|similar jobs|other jobs|more jobs|jobs you may (also )?like|you may also like|recommended jobs)/i;
const NOT_REQUIREMENT = /(clearance|ts\/sci|secret|years of (history|growth|success|innovation|experience helping)|over the (last|past)|for (more than|over) \d+ years|founded|since \d{4})/i;
// House rule is 7 (_custom.md "morning"); YEARS_MIN=5 is tested in the 2026-12-18 bottleneck review (0 of 21 reports asking 5+ reached 3.8).
const YEARS_MIN = Number(process.env.YEARS_MIN || 7);
function yearsRule(textRaw) {
  const cut = textRaw.search(SIDEBAR);
  const text = cut > 400 ? textRaw.slice(0, cut) : textRaw;
  let max = 0, quote = '';
  for (const re of YEARS) {
    let m;
    while ((m = re.exec(text))) {
      const y = Number(m[1]);
      const ctx = text.slice(Math.max(0, m.index - 120), m.index + m[0].length + 120);
      if (NOT_REQUIREMENT.test(ctx)) continue;
      if (y >= YEARS_MIN && y <= 25 && y > max) { max = y; quote = m[0]; }
    }
  }
  return max >= YEARS_MIN ? `years: asks for ${max}+ years ("${quote.slice(0, 50)}")` : null;
}

const PERMIT = [
  /no\s+(?:visa\s+)?sponsorship/i, /(?:unable|not able|cannot|can't|do not|does not|don't|doesn't|won't|will not)\s+(?:to\s+)?(?:offer\s+|provide\s+)?(?:visa\s+)?sponsor/i,
  /sponsorship\s+(?:is\s+)?not\s+(?:available|offered|provided)/i,
  /must\s+(?:already\s+)?(?:have|hold|possess)\s+(?:the\s+)?(?:legal\s+)?right\s+to\s+work/i,
  /(?:already\s+)?(?:have|hold)\s+the\s+(?:legal\s+)?right\s+to\s+work\s+in/i,
  /must\s+be\s+(?:legally\s+)?(?:authori[sz]ed|eligible|entitled)\s+to\s+work/i,
  /(?:eu|eea|uk|swiss)\s+(?:citizens?|nationals?|passport)\s+only/i, /only\s+(?:eu|eea|uk)\s+(?:citizens?|nationals?)/i,
  /valid\s+(?:eu|european)\s+work\s+(?:permit|authori[sz]ation)\s+(?:is\s+)?required/i,
  /(?:eu|european)\s+work\s+(?:permit|authori[sz]ation)\s+required/i,
];
const DE_LOC = /(germany|deutschland|berlin|münchen|munich|hamburg|köln|cologne|frankfurt|stuttgart|düsseldorf|leipzig|dresden|chemnitz|nürnberg|nuremberg|hannover|bremen|bonn|karlsruhe|mannheim|essen|dortmund)/i;
function permitRule(text, location) {
  if (DE_LOC.test(location || '')) return null; // Germany: the student permit and Blue Card path apply instead
  for (const re of PERMIT) { const m = re.exec(text); if (m) return `permit: "${m[0].slice(0, 70)}" (outside Germany)`; }
  return null;
}

// Title rule (added 2026-12-18 at the user's request): skip full-stack and front-end roles. A title that also says
// back-end ("Full Stack Forward Engineer (Backend & AI)", "Backend-oriented Full Stack") is kept: those are backend roles.
const FRONT_FULL = /(front[\s-]?end|full[\s-]?stack)/i;
const BACKEND_IN_TITLE = /(back[\s-]?end|backend)/i;
// QA / test roles (added 2026-12-18 at the user's request): never queue them. The scan blocks them too (portals.yml).
const QA_TITLE = /(\bqa\b|\btesters?\b|test automation|quality assurance|\bsdet\b|test engineer|testautomatisierung)/i;
// Level titles above yours (added 2026-12-18): house rule from _custom.md "morning" step 1 (senior/staff/lead/manager).
// PMTS / LMTS / SMTS / MTS are Salesforce's principal / lead / senior / member of technical staff levels.
const SENIOR_TITLE = /(\bsenior\b|\bsr\.?(?=\s)|\bstaff\b|\bprincipal\b|\bdistinguished\b|\bpmts\b|\blmts\b|\bsmts\b|\bmts\b|member of technical staff|\blead\b(?!\s*gen)|\barchitect\b|\bhead of\b|\bdirector\b|\bmanager\b|\bvp\b|vice president|\bchief\b|teamleiter|abteilungsleiter)/i;
const INFRA_TITLE = /(platform engineer|platform developer|platform software engineer|kubernetes|\bk8s\b|\bgcp\b|\baws\b|\bazure\b|devops|\bsre\b|site reliability|infrastructure engineer|infrastructure developer|\binfrastructure\b|terraform|cloud (platform|engineer|architect|developer|infrastructure|native)|\bmlops\b|platform engineer.{0,20}\b(cloud|aws|gcp|azure)\b)/i;
// Staffing / recruiting agencies and consultancies (added 2026-12-18). The batch holds these on "which agency did this
// posting come through?" (12 of 100 rows) and every held row still uses one of the 40 daily evaluations. Matched on the
// company name only; back-tested: 0 of the 80 scored reports with a 3.8+ score match, 12 of 12 held rows do.
const AGENCY_CO = /\b(recruit\w*|procruitment|staffing|bemanning|rekrytering|headhunt\w*|talent\w*|manpower|adecco|randstad|hays|michael page|robert half|experis|brunel|harvey nash|computer futures|hudson|kelly services|modis|gi group|page personnel|amoria|emagine|itds|connectis|consulting ab|konsult\w*|resources ab|neotalent|nordic investin|friday väst|soros)\b/i;
function agencyRule(company) {
  const m = AGENCY_CO.exec(company || '');
  return m ? `agency: "${m[0]}" in the company name (staffing / recruiting / consulting; employer hidden, the batch would hold it)` : null;
}
function roleTypeRule(title) {
  const sen = SENIOR_TITLE.exec(title);
  if (sen) return `title: "${sen[0].toLowerCase()}" level role (above your level)`;
  // The title names another language and no Node.js/TypeScript/JavaScript ("TS" counts): skip, whatever the page says.
  if (!NODE_OK.test(title) && !/\bts\b/i.test(title)) {
    for (const [name, re] of OTHER_STACKS) {
      if (new RegExp(re.source, 'i').test(title)) return `stack: ${name} in the title, no Node.js/TypeScript/JavaScript in the title`;
    }
  }
  // Platform Engineer titles (2026-12-18, user's call: 30 evaluations, 0 keepers, avg 2.02) and cloud / infrastructure roles (same day): no cloud, Kubernetes or Terraform in cv.md.
  // A title that also says back-end or Node/TypeScript ("Backend Engineer (AWS)") is kept.
  if (INFRA_TITLE.test(title) && !BACKEND_IN_TITLE.test(title) && !NODE_OK.test(title) && !/\bts\b/i.test(title)) {
    return `title: "${INFRA_TITLE.exec(title)[0].toLowerCase()}" role (cloud / infrastructure, not in your CV)`;
  }
  if (QA_TITLE.test(title)) return `title: "${QA_TITLE.exec(title)[0].toLowerCase()}" role (QA / test)`;
  if (!FRONT_FULL.test(title) || BACKEND_IN_TITLE.test(title)) return null;
  return `title: "${FRONT_FULL.exec(title)[0].toLowerCase()}" role (no back-end in the title)`;
}

export function screenJob({ title = '', text = '', location = '' }) {
  return roleTypeRule(title) ?? stackRule(title, text) ?? yearsRule(text) ?? permitRule(text, location);
}

// ---- page text (cached, same cache as prescreen-queue.mjs) ----------------------------------------
const strip = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&amp;|&#\d+;|&[a-z]+;/g, ' ').replace(/\s+/g, ' ');
async function getText(url) {
  if (url.startsWith('local:')) return read(join(data, url.slice(6)));
  const f = join(cacheDir, createHash('sha1').update(url).digest('hex') + '.txt');
  if (existsSync(f)) return read(f);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 (job-search screen)' } });
    if (!res.ok) return '';
    const text = strip(await res.text());
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(f, text);
    return text;
  } catch { return ''; }
}

// ---- back-test: rules vs. the scores Claude already gave -------------------------------------------
if (TEST) {
  const rep = join(data, 'reports');
  const jobs = [];
  for (const f of existsSync(rep) ? readdirSync(rep).filter((x) => x.endsWith('.md')) : []) {
    const t = read(join(rep, f));
    const sc = parseFloat((t.match(/\*\*Score:\*\*\s*([\d.]+)/) || [])[1]);
    const head = (t.match(/^# Evaluation:\s*(.+)$/m) || [])[1] || '';
    const jd = t.includes('## Job Description (archived verbatim)') ? t.split('## Job Description (archived verbatim)')[1].split('## Machine Summary')[0] : '';
    const loc = (jd.match(/\*\*Location:\*\*\s*([^\n]+)/i) || jd.match(/^Location:\s*([^\n]+)/im) || [])[1] || '';
    if (!Number.isNaN(sc) && jd.length > 400) jobs.push({ f, sc, title: head, text: jd, location: loc });
  }
  const res = jobs.map((j) => ({ ...j, reason: screenJob(j) }));
  const skipped = res.filter((r) => r.reason), kept = res.filter((r) => !r.reason);
  const good = (r) => r.sc >= 3.8;
  const avg = (a) => (a.reduce((t, x) => t + x.sc, 0) / (a.length || 1)).toFixed(2);
  console.log(`reports back-tested: ${res.length} (only reports with an archived JD; discarded jobs have no report)`);
  console.log(`rules would SKIP  ${String(skipped.length).padStart(3)}   avg score ${avg(skipped)}   scored 3.8+: ${skipped.filter(good).length}`);
  console.log(`rules would KEEP  ${String(kept.length).padStart(3)}   avg score ${avg(kept)}   scored 3.8+: ${kept.filter(good).length}`);
  console.log(`\nWRONGLY SKIPPED (Claude gave 3.8+): ${skipped.filter(good).length}`);
  for (const w of skipped.filter(good)) console.log(`  score ${w.sc}  ${w.f}\n    ${w.reason}`);
  console.log(`\nCORRECTLY SKIPPED (under 3.8): ${skipped.filter((r) => !good(r)).length}`);
  for (const w of skipped.filter((r) => !good(r)).slice(0, 12)) console.log(`  score ${w.sc}  ${w.f.slice(0, 40)}  ${w.reason.slice(0, 90)}`);
  console.log('\nNote: reports exist for jobs scoring roughly 2-4.5; jobs Claude discarded very low are not in this sample, so the real catch rate is higher than shown.');
  process.exit(0);
}

// ---- live / dry-run on the waiting queue ------------------------------------------------------------
if (!existsSync(inputFile)) { console.log('no queue yet; nothing to screen'); process.exit(0); }
const processed = new Set(read(stateFile).split('\n').slice(1).map((l) => l.split('\t')[1]).filter(Boolean));
// ---- failures that no retry can fix (added 2026-12-18, run report waste items 1 and 4) ----------------------------
// A posting whose page the batch cannot read ("JD unavailable": cookie wall, empty page, site menu only) fails again on
// every retry and costs an evaluation slot each time. (a) Rows that already failed that way leave the queue input.
// (b) A host where 3+ rows failed that way and none ever got a score is treated as unreadable: its waiting rows are skipped.
const UNREADABLE = /(JD unavailable|cookie[- ]consent|only .{0,40}(navigation|site chrome|menu)|JD file (was |is |held )?empty|no (job|posting) (content|text)|returned a different posting)/i;
const stateRows = read(stateFile).split('\n').slice(1).filter(Boolean).map((l) => l.split('\t'));
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const permFail = new Map(); // url -> reason
const hostStat = new Map();
for (const c of stateRows) {
  const [, u, status, , , , score, err = ''] = c;
  const h = hostOf(u); if (!h) continue;
  const s = hostStat.get(h) ?? { bad: 0, scored: 0 };
  if (status === 'failed' && UNREADABLE.test(err)) { s.bad++; permFail.set(u, 'failed: page unreadable by the batch (JD unavailable), a retry cannot fix it'); }
  if (!Number.isNaN(parseFloat(score))) s.scored++;
  hostStat.set(h, s);
}
const unreadableHost = new Map([...hostStat].filter(([, s]) => s.bad >= 3 && s.scored === 0).map(([h, s]) => [h, `source: ${h} pages cannot be read by the batch (${s.bad} of ${s.bad} past evaluations failed with JD unavailable, none scored)`]));
const lines = read(inputFile).split('\n').filter((l) => l.trim());
const head = lines.filter((l) => l.startsWith('#') || l.startsWith('id\t'));
const rows = lines.filter((l) => !(l.startsWith('#') || l.startsWith('id\t')));
const meta = new Map(); // url -> {company,title,location}
for (const l of read(pipelineFile).split('\n')) {
  const m = /^- \[ \] (\S+) \| ([^|]*) \| ([^|]*) \| ([^|]*) \|/.exec(l);
  if (m) meta.set(m[1], { company: m[2].trim(), title: m[3].trim(), location: m[4].trim(), posted: (/posted:\s*(\d{4}-\d{2}-\d{2})/.exec(l) || [])[1] || '' });
}
const urlOf = (l) => l.split('\t')[1];
const waitingRows = rows.filter((l) => !processed.has(urlOf(l)));

// 1) content rules on the first MAX_ROWS waiting rows
const verdict = new Map();
const q = waitingRows.slice(0, MAX_ROWS);
await Promise.all(Array.from({ length: 6 }, async () => {
  while (q.length) {
    const l = q.shift(), url = urlOf(l), m = meta.get(url) ?? {};
    const age = m.posted ? Math.floor((Date.now() - Date.parse(m.posted)) / 864e5) : null;
    const hostHit = unreadableHost.get(hostOf(url));
    if (hostHit) { verdict.set(url, hostHit); continue; }
    if (age !== null && age > MAX_AGE) { verdict.set(url, `age: posted ${age} days ago (limit ${MAX_AGE})`); continue; }
    // Title rules need no page text: apply them first, so a posting whose page cannot be downloaded is still screened.
    const titleHit = roleTypeRule(m.title ?? '') || agencyRule(m.company);
    if (titleHit) { verdict.set(url, titleHit); continue; }
    const text = await getText(url);
    verdict.set(url, text ? screenJob({ title: m.title ?? '', text, location: m.location ?? '' }) : null);
  }
}));
const skips = [...verdict].filter(([, r]) => r);
for (const l of rows) { const u = urlOf(l); if (permFail.has(u)) skips.push([u, permFail.get(u)]); }

// 1b) duplicates (added 2026-12-18): the same company + title + city twice in the waiting queue, or a job already in
// the tracker under the same company + title. The first waiting copy stays; later copies are skipped. Different cities
// of the same role (Warsaw vs Berlin) are different postings and stay.
const normTitle = (s) => (s || '').toLowerCase().replace(/\((?:[^)]*(?:gender|m\/w|w\/m|m\/f|f\/m|h\/f|f\/h|d\))[^)]*)\)/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').replace(/\b(all genders|m w d|w m d|m f d|h f)\b/g, ' ').replace(/\s+/g, ' ').trim();
const normCo = (s) => (s || '').toLowerCase().replace(/\b(gmbh|ag|ab|aktiebolag|sp z o o|s r o|a s|inc|ltd|llc|se|bv|nv|sa|sas|ug|co)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
// City key (2026-12-18): "hybrid, Warszawa" = "Warsaw, Poland". Strip the work-mode prefix, drop accents, map local spellings.
const CITY_ALIAS = { warszawa: 'warsaw', krakow: 'krakow', cracow: 'krakow', wroclaw: 'wroclaw', gdansk: 'gdansk', poznan: 'poznan', lisboa: 'lisbon', praha: 'prague', munchen: 'munich', koln: 'cologne', wien: 'vienna', kobenhavn: 'copenhagen', goteborg: 'gothenburg', antwerpen: 'antwerp', anvers: 'antwerp', bruxelles: 'brussels', brussel: 'brussels', zurich: 'zurich', geneve: 'geneva', milano: 'milan', roma: 'rome', sevilla: 'seville', nuernberg: 'nuremberg', dusseldorf: 'dusseldorf', malmo: 'malmo', lyon: 'lyon', den: 'den' };
const firstCity = (s) => {
  const w = (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0142/g, 'l')
    .replace(/\b(hybrid|remote|on-?site|home ?office|fully remote|flexible)\b[,; ]*/g, '')
    .split(/[,;/(·–-]/)[0].replace(/[^a-z ]+/g, '').trim().split(' ')[0];
  return CITY_ALIAS[w] || w;
};
const trackerKeys = new Map();
for (const l of read(join(data, 'data/applications.md')).split('\n')) {
  const c = l.split('|').map((x) => x.trim());
  if (/^\d+$/.test(c[1] || '') && c[3] && c[4]) trackerKeys.set(`${normCo(c[3])}::${normTitle(c[4])}`, `#${c[1]} ${c[6] || ''}`.trim());
}
const dupSeen = new Map();
for (const l of waitingRows) {
  const url = urlOf(l);
  if (verdict.get(url)) continue;
  const m = meta.get(url);
  if (!m?.company || !m?.title) continue;
  const key = `${normCo(m.company)}::${normTitle(m.title)}`;
  if (trackerKeys.has(key)) { skips.push([url, `duplicate: already in the tracker as ${trackerKeys.get(key)}`]); continue; }
  const k2 = `${key}::${firstCity(m.location)}`;
  if (dupSeen.has(k2)) { skips.push([url, 'duplicate: same company, title and city as another waiting job']); continue; }
  dupSeen.set(k2, url);
}

// 2) per-company cap over ALL waiting rows (queue order = priority order); extras move to the end
const seenCo = new Map(), deferred = new Set();
for (const l of waitingRows) {
  const url = urlOf(l);
  if (verdict.get(url)) continue;
  const co = (meta.get(url)?.company ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!co) continue;
  const n = (seenCo.get(co) ?? 0) + 1;
  seenCo.set(co, n);
  if (n > CAP) deferred.add(url);
}

const fmt = (u) => `${meta.get(u)?.company ?? '?'} | ${meta.get(u)?.title ?? '?'} | ${meta.get(u)?.location ?? '?'}`;
const out = [
  `waiting rows: ${waitingRows.length}; checked content of ${Math.min(MAX_ROWS, waitingRows.length)}; unreadable pages are kept for Claude`,
  `WOULD SKIP ${skips.length}:`, ...skips.map(([u, r]) => `  ${fmt(u)}\n    ${r}`),
  `WOULD MOVE TO END (more than ${CAP} per company) ${deferred.size}:`, ...[...deferred].map((u) => `  ${fmt(u)}`),
];
writeFileSync(previewFile, out.join('\n') + '\n');
const by = {};
for (const [, r] of skips) { const k = r.split(':')[0]; by[k] = (by[k] || 0) + 1; }
console.log(`screen (${APPLY ? 'APPLY' : 'dry run, nothing changed'}): checked ${Math.min(MAX_ROWS, waitingRows.length)} of ${waitingRows.length} waiting`);
console.log(`  would skip ${skips.length} ${JSON.stringify(by)}; would move ${deferred.size} to the end (company cap ${CAP})`);
console.log(`  full list: my-data/data/screen-preview.txt`);

if (APPLY) {
  const skipSet = new Set(skips.map(([u]) => u));
  copyFileSync(inputFile, join(data, 'data/batch-input.tsv.screen.bak'));
  const keepRows = rows.filter((l) => !skipSet.has(urlOf(l)));
  const front = keepRows.filter((l) => !deferred.has(urlOf(l))), back = keepRows.filter((l) => deferred.has(urlOf(l)));
  writeFileSync(inputFile, [...head, ...front, ...back].join('\n') + '\n');
  mkdirSync(dirname(logFile), { recursive: true });
  let pipe = read(pipelineFile);
  for (const [u, r] of skips) {
    appendFileSync(logFile, `${new Date().toISOString().slice(0, 10)}\t${u}\tskip\t${r}\n`);
    const esc = u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pipe = pipe.replace(new RegExp(`^- \\[ \\] ${esc}( \\|.*)?$`, 'm'), `- [x] #-- | ${u} | skipped (screen: ${r.replace(/[|\n]/g, ' ')})`);
  }
  writeFileSync(pipelineFile, pipe);
  console.log(`applied: removed ${skipSet.size} from the queue, reordered ${back.length}. Backup: my-data/data/batch-input.tsv.screen.bak`);
}
