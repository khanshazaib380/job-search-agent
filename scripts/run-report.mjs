#!/usr/bin/env node
// run-report.mjs: before/after report for one daily run. Free: no network, no model.
//   node scripts/run-report.mjs --snapshot <file>                         save the "before" numbers
//   node scripts/run-report.mjs --snapshot <file> --out <report.md> [--exit-code N]   write the report
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const D = join(root, 'my-data');
const arg = (n) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : null; };
const snapFile = arg('--snapshot'), outFile = arg('--out'), exitCode = arg('--exit-code');
const rd = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const lines = (f) => rd(f).split('\n').filter(Boolean);
const files = {
  state: join(root, 'engine/batch/batch-state.tsv'), input: join(root, 'engine/batch/batch-input.tsv'),
  pipeline: join(D, 'data/pipeline.md'), screen: join(D, 'data/screen.log'), prescreen: join(D, 'data/prescreen.log'),
  discard: join(root, 'engine/batch/logs/discard.log'), run: join(D, 'data/daily-run.log'), scanRuns: join(D, 'data/scan-runs.tsv'),
  scanHist: join(D, 'data/scan-history.tsv'), stats: join(D, 'data/source-stats.json'), apps: join(D, 'data/applications.md'),
};
const waiting = () => {
  const done = new Set(lines(files.state).slice(1).map((l) => l.split('\t')[1]));
  return lines(files.input).filter((l) => !l.startsWith('#') && !l.startsWith('id\t')).map((l) => l.split('\t')[1]).filter((u) => !done.has(u));
};
const reportNums = () => readdirSync(join(D, 'reports')).filter((f) => f.endsWith('.md'));

if (snapFile && !outFile) {
  const s = {
    started: new Date().toISOString(), runLogBytes: existsSync(files.run) ? statSync(files.run).size : 0,
    stateRows: lines(files.state).length - 1, waiting: waiting().length, reports: reportNums(),
    screenLines: lines(files.screen).length, prescreenLines: lines(files.prescreen).length, discardLines: lines(files.discard).length,
    scanRunRows: lines(files.scanRuns).length, scanHistRows: lines(files.scanHist).length,
    tracker: lines(files.apps).filter((l) => /^\|\s*\d+/.test(l)).length, stats: rd(files.stats),
    queueTop: waiting().slice(0, 40),
  };
  writeFileSync(snapFile, JSON.stringify(s));
  console.log(`run report: snapshot saved (${s.waiting} waiting, ${s.stateRows} state rows)`);
  process.exit(0);
}
if (!snapFile || !outFile) { console.error('usage: --snapshot <file> [--out <report.md>]'); process.exit(2); }

const b = JSON.parse(rd(snapFile));
const now = new Date();
const mins = Math.round((now - new Date(b.started)) / 60000);
const meta = new Map();
for (const l of lines(files.pipeline)) {
  const m = /^- \[.\] (\S+) \| (.*)$/.exec(l); if (!m) continue;
  const c = m[2].split(' | ').map((s) => s.trim()); meta.set(m[1], { company: c[0] || '', title: c[1] || '', loc: c[2] || '' });
}
const portalOf = new Map();
for (const l of lines(files.scanHist).slice(1)) { const c = l.split('\t'); if (c[0]) portalOf.set(c[0], { portal: c[2], company: c[4], title: c[3], loc: c[6] }); }
const nameOf = (u) => { const m = meta.get(u) || {}; const h = portalOf.get(u) || {}; return { company: m.company || h.company || '?', title: m.title || h.title || u.slice(0, 60), loc: m.loc || h.loc || '' }; };
const esc = (s) => String(s ?? '').replace(/\|/g, '/');
const GOOD = /(back[\s-]?end|node\.?js|nodejs|typescript|nestjs)|((working student|werkstudent|student).*(software|entwickl|develop|engineer|programm))/i;
const DE = /(germany|deutschland|berlin|münchen|munich|hamburg|köln|cologne|frankfurt|stuttgart|düsseldorf|leipzig|dresden|chemnitz|nürnberg|hannover|bremen)/i;

// evaluations since the snapshot
const stateRows = lines(files.state).slice(1).map((l) => l.split('\t'));
const newEval = stateRows.slice(b.stateRows);
const repByNum = new Map();
for (const f of reportNums()) { const n = f.split('-')[0]; repByNum.set(String(Number(n)), f); }
const evalRows = newEval.map((c) => {
  const [id, url, status, , , rep, score, err] = c; const n = nameOf(url);
  return { id, url, status, rep, score: parseFloat(score), err, ...n, portal: portalOf.get(url)?.portal || '' };
});
const scored = evalRows.filter((r) => !Number.isNaN(r.score));
const keep38 = scored.filter((r) => r.score >= 3.8).sort((a, c) => c.score - a.score);
const keep40 = scored.filter((r) => r.score >= 4.0);
const held = evalRows.filter((r) => r.status === 'needs_confirmation');
const failed = evalRows.filter((r) => r.status === 'failed');
const paused = evalRows.filter((r) => /paused|limit/i.test(r.status + r.err));
const goodEval = evalRows.filter((r) => GOOD.test(r.title)).length;

// scan
const sr = lines(files.scanRuns); const srHead = sr[0].split('\t'); const scanNew = sr.slice(b.scanRunRows);
const scanObj = (l) => Object.fromEntries(srHead.map((h, i) => [h, l.split('\t')[i] ?? '']));
const scans = scanNew.map(scanObj);
const addedUrls = lines(files.scanHist).slice(b.scanHistRows).map((l) => l.split('\t')).filter((c) => c[5] === 'added');
const addedGood = addedUrls.filter((c) => GOOD.test(c[3] || ''));
const addedDE = addedUrls.filter((c) => DE.test(c[6] || ''));
const byPortal = {}; addedUrls.forEach((c) => { byPortal[c[2]] = (byPortal[c[2]] || 0) + 1; });

// screen / prescreen / discards
const screenNew = lines(files.screen).slice(b.screenLines).map((l) => l.split('\t'));
const reason = (t) => (/^(\w+):/.exec(t || '') || [, 'other'])[1];
const screenBy = {}; screenNew.forEach((c) => { const k = reason(c[3]); screenBy[k] = (screenBy[k] || 0) + 1; });
const preNew = lines(files.prescreen).slice(b.prescreenLines).map((l) => l.split('\t'));
const preBy = {}; preNew.forEach((c) => { const k = (/^(\w+) (required|blocker)/.exec(c[3] || '') || [, (c[3] || 'other').slice(0, 24)])[1]; preBy[k] = (preBy[k] || 0) + 1; });
const discNew = lines(files.discard).slice(b.discardLines).map((l) => l.split('\t'));

// run log
const log = rd(files.run); const logNew = log.slice(b.runLogBytes);
const budget = (/evaluation budget today:[^\n]*/.exec(logNew) || [])[0] || 'not printed (budget not below the 40 cap)';
const finish = (/evaluation finished:[^\n]*/.exec(logNew) || [])[0] || 'no "evaluation finished" line';
const warns = logNew.split('\n').filter((l) => /(WARN|warning|failed|error|limit|paused)/i.test(l) && !/^\s*$/.test(l)).slice(0, 25);

// queue after
const q = waiting(); const top = q.slice(0, 40);
const comp = (arr) => ({ good: arr.filter((u) => GOOD.test(nameOf(u).title)).length, de: arr.filter((u) => DE.test(nameOf(u).loc)).length });
const qa = comp(top), qb = comp(b.queueTop);
const stats = (() => { try { return JSON.parse(rd(files.stats)).sources; } catch { return {}; } })();
const outDir = join(D, 'output');
const prepFor = (rep) => { const f = join(outDir, 'prep', String(Number(rep)).padStart(3, '0') + '.md'); return existsSync(f) ? 'output/prep/' + String(Number(rep)).padStart(3, '0') + '.md' : '—'; };
const pdfFor = (rep) => { const p = String(Number(rep)).padStart(3, '0') + '-'; const f = readdirSync(outDir).find((x) => x.startsWith(p) && x.endsWith('.pdf')); return f ? 'output/' + f : '—'; };

const o = [];
o.push(`# Run report: ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC (${mins} min after start)`, '');
o.push(`Started ${b.started.slice(0, 16).replace('T', ' ')} UTC. Exit code of the run: ${exitCode ?? 'n/a'}.`, '');
o.push('## 1. Result in one table', '', '| Measure | Value |', '|---|---|',
  `| Evaluations used | ${evalRows.length} (${scored.length} scored, ${held.length} held, ${failed.length} failed) |`,
  `| Reached 3.8+ | ${keep38.length} |`, `| Reached 4.0+ | ${keep40.length} |`,
  `| Hit rate (3.8+ / scored) | ${scored.length ? Math.round((100 * keep38.length) / scored.length) : 0}% |`,
  `| Good-title jobs among evaluations | ${goodEval} of ${evalRows.length} |`,
  `| Queue waiting | ${b.waiting} before, ${q.length} after |`, `| Tracker rows | ${b.tracker} before |`, '');
o.push(`Budget line: ${budget}`, `Finish line: ${finish}`, '');
o.push('## 2. Jobs that reached 3.8+', '');
if (keep38.length) {
  o.push('| Score | Company | Role | Location | Source | Report | CV PDF | Prep file |', '|---|---|---|---|---|---|---|---|');
  keep38.forEach((r) => o.push(`| ${r.score} | ${esc(r.company)} | ${esc(r.title)} | ${esc(r.loc)} | ${r.portal} | ${repByNum.get(String(Number(r.rep))) ? 'reports/' + repByNum.get(String(Number(r.rep))) : '—'} | ${pdfFor(r.rep)} | ${prepFor(r.rep)} |`));
} else o.push('None in this run.');
o.push('', '## 3. Every evaluation in this run', '');
o.push('| # | Status | Score | Company | Role | Location | Source | Good title |', '|---|---|---|---|---|---|---|---|');
evalRows.forEach((r, i) => o.push(`| ${i + 1} | ${r.status} | ${Number.isNaN(r.score) ? '—' : r.score} | ${esc(r.company)} | ${esc(r.title)} | ${esc(r.loc)} | ${r.portal} | ${GOOD.test(r.title) ? 'yes' : ''} |`));
if (!evalRows.length) o.push('| | no evaluations | | | | | | |');
if (held.length || failed.length) {
  o.push('', '### Held or failed', '');
  [...held, ...failed].forEach((r) => o.push(`- ${r.status}: ${esc(r.company)}, ${esc(r.title)}: ${esc(r.err).slice(0, 140)}`));
  o.push('', 'Retry failed rows with `bash engine/batch/batch-runner.sh --retry-failed`; resume paused ones with `--resume-paused`.');
}
o.push('', '## 4. Scan', '');
if (scans.length) {
  scans.forEach((s) => o.push(`- ${s.timestamp.slice(0, 16)} ${s.status}: found ${s.found}, dropped by title ${s.filtered_title}, location ${s.filtered_location}, age ${s.filtered_posting_age}, blacklist ${s.filtered_blacklist}, dupes ${s.dupes}, **new ${s.new_added}**, errors ${s.errors}`));
} else o.push('No new row in scan-runs.tsv (the scan did not finish or did not run).');
o.push('', `New jobs logged in scan history: ${addedUrls.length}; with back-end/Node/TypeScript/student titles: ${addedGood.length}; in Germany: ${addedDE.length}.`, '',
  'New jobs by source: ' + (Object.entries(byPortal).sort((a, c) => c[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${v}`).join(', ') || 'none') + '.');
if (addedGood.length) { o.push('', 'New good-title jobs (first 15):'); addedGood.slice(0, 15).forEach((c) => o.push(`- ${esc(c[4])}: ${esc(c[3])} (${esc(c[6])}) [${c[2]}]`)); }
o.push('', '## 5. Free screen and pre-screen', '', 'Screen removals: ' + (Object.entries(screenBy).map(([k, v]) => `${k} ${v}`).join(', ') || 'none') + `. Pre-screen removals: ${preNew.length} (${Object.entries(preBy).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}).`, '');
if (screenNew.length) { o.push('Screen detail (first 40):'); screenNew.slice(0, 40).forEach((c) => o.push(`- ${c[1]?.slice(0, 80)} : ${esc(c[3]).slice(0, 110)}`)); }
o.push('', '## 6. Queue', '', `Waiting: ${b.waiting} before, ${q.length} after. First 40 before: ${qb.good} good titles, ${qb.de} in Germany. First 40 after: ${qa.good} good titles, ${qa.de} in Germany.`, '', 'Next 15 in line:', '');
top.slice(0, 15).forEach((u, i) => { const n = nameOf(u); o.push(`${i + 1}. ${esc(n.company)}: ${esc(n.title)} (${esc(n.loc)})`); });
o.push('', '## 7. Discarded below the minimum score', '', `${discNew.length} logged in discard.log during the run.`);
discNew.slice(0, 30).forEach((c) => { const n = nameOf(c[2]); o.push(`- ${esc(n.company)}: ${esc(n.title)} (${c[3]})`); });
o.push('', '## 8. Source keeper rates after the run', '', '| Source | Keepers / tried | Sorter penalty |', '|---|---|---|');
Object.entries(stats).sort((a, c) => c[1].tried - a[1].tried).slice(0, 12).forEach(([k, v]) => o.push(`| ${k} | ${v.keepers}/${v.tried} | ${v.penalty} |`));
o.push('', '(The stats file is refreshed at the start of the next daily run, so this table shows the values the run used.)', '', '## 9. Warnings and errors in the run log', '');
o.push(...(warns.length ? warns.map((w) => '- ' + w.slice(0, 200)) : ['None found.']));
o.push('', '## 10. Next action', '');
o.push(keep40.length ? `Type: prepare ${esc(keep40.sort((a, c) => c.score - a.score)[0].company)}` : keep38.length ? `Review ${esc(keep38[0].company)} (${keep38[0].score}); no 4.0+ job in this run.` : 'No 3.8+ job in this run. See sections 3 and 7 for why.');
writeFileSync(outFile, o.join('\n') + '\n');
console.log('run report written: ' + outFile);
