#!/usr/bin/env node
// sources.mjs — the source registry: what each job source is, whether it was tested and works, and an
// on/off switch for the ones that are wired into the scans. No network, no Claude tokens.
//
//   ./jobs sources                                  every source, grouped by category
//   ./jobs sources --category country --status working
//   ./jobs sources --search forem                   find one
//   ./jobs sources disable "Net-Empregos"           switch a wired source off (edits config/europe.yml or portals.yml)
//   ./jobs sources enable  "Net-Empregos"
//
// The registry is my-data/config/source-registry.yml (also a plain file you can read). A source only
// has a switch when its `ref` names an entry in config/europe.yml or portals.yml; company boards are
// switched by editing the company lists in europe.yml.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, yaml } from './lib.mjs';

const REGISTRY = join(DATA, 'config', 'source-registry.yml');
const FILES = [join(DATA, 'config', 'europe.yml'), join(DATA, 'portals.yml')];
const CATS = { 'global-eu': '1. Global and European job boards', country: '2. Country-specific job boards', tech: '3. Technology-specific job boards', company: '4. Official company career pages', ats: '5. ATS and recruitment platforms' };
const ICON = { working: '✅', partial: '🟡', 'needs-key': '🔑', 'not-integrated': '·', blocked: '⛔', 'apify-only': '💲' };

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
if (!existsSync(REGISTRY)) { console.error('sources: my-data/config/source-registry.yml is missing.'); process.exit(2); }
const reg = yaml.load(readFileSync(REGISTRY, 'utf8')).sources;

const globToRe = (g) => new RegExp('^' + g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
const bare = (n) => n.replace(/^\[[A-Z]{2}\]\s*/, '');
const NO_SWITCH = new Set(['-', 'europe-companies.yml', 'global_companies', undefined, null]);

/** Find config entries (name lines) in europe.yml / portals.yml matching a registry ref. */
function findEntries(ref) {
  const re = globToRe(bare(ref));
  const hits = [];
  for (const file of FILES) {
    if (!existsSync(file)) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const m = line.match(/name:\s*"([^"]+)"|name:\s*([^,}#\n]+?)\s*(?:,|}|#|$)/);
      if (!m || /^\s*#/.test(line)) return;
      const name = (m[1] ?? m[2]).trim();
      if (!re.test(bare(name))) return;
      // an entry line: inline map ({ name: ..., enabled: ... }) or a block item (- name: ...)
      const inline = /\{/.test(line) && /enabled:\s*(true|false)/.test(line);
      let at = inline ? i : -1;
      if (!inline && /^\s*-\s*name:/.test(line)) for (let j = i; j < Math.min(i + 14, lines.length); j++) { if (/^\s*enabled:\s*(true|false)/.test(lines[j])) { at = j; break; } if (j > i && /^\s*-\s*name:/.test(lines[j])) break; }
      if (at >= 0) hits.push({ file, at, name, on: /enabled:\s*true/.test(lines[at]) });
    });
  }
  return hits;
}

function setEnabled(entries, on) {
  const byFile = new Map();
  for (const e of entries) byFile.set(e.file, [...(byFile.get(e.file) ?? []), e]);
  for (const [file, list] of byFile) {
    const lines = readFileSync(file, 'utf8').split('\n');
    for (const e of list) lines[e.at] = lines[e.at].replace(/enabled:\s*(true|false)/, `enabled: ${on}`);
    writeFileSync(file, lines.join('\n'));
  }
}

const cmd = ['enable', 'disable'].includes(args[0]) ? args[0] : null;
if (cmd) {
  const q = (args[1] ?? '').toLowerCase();
  if (!q) { console.error(`usage: ./jobs sources ${cmd} "<name>"`); process.exit(2); }
  const rows = reg.filter((r) => r.name.toLowerCase().includes(q) || String(r.ref).toLowerCase().includes(q));
  if (!rows.length) { console.error(`sources: nothing in the registry matches "${args[1]}". Try ./jobs sources --search ${q}`); process.exit(1); }
  let changed = 0;
  for (const r of rows) {
    if (NO_SWITCH.has(r.ref) || /^Apify/.test(r.ref)) { console.log(`- ${r.name}: no switch (${r.ref === 'europe-companies.yml' ? 'company boards: edit the company list for the country in config/europe.yml' : r.status}).`); continue; }
    const entries = findEntries(r.ref);
    if (!entries.length) { console.log(`- ${r.name}: no config entry named "${r.ref}" found.`); continue; }
    const want = cmd === 'enable';
    const todo = entries.filter((e) => e.on !== want);
    setEnabled(todo, want);
    changed += todo.length;
    console.log(`- ${r.name}: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}, ${todo.length} switched ${want ? 'ON' : 'OFF'} (${entries.map((e) => e.name).slice(0, 3).join(', ')}${entries.length > 3 ? ', …' : ''})`);
    if (want && ['blocked', 'not-integrated', 'apify-only'].includes(r.status)) console.log(`  note: status is "${r.status}" in the registry — see its note before relying on it.`);
  }
  console.log(changed ? 'Takes effect on the next scan.' : 'Nothing changed.');
  process.exit(0);
}

const cat = flag('--category'), st = flag('--status'), q = (flag('--search') ?? '').toLowerCase();
const rows = reg.filter((r) => (!cat || r.category === cat) && (!st || r.status === st) && (!q || `${r.name} ${r.countries} ${r.note}`.toLowerCase().includes(q)));
const state = (r) => {
  if (NO_SWITCH.has(r.ref) || /^Apify/.test(r.ref)) return r.status === 'working' ? 'on' : '-';
  const e = findEntries(r.ref);
  if (!e.length) return '-';
  return e.every((x) => x.on) ? 'on' : e.some((x) => x.on) ? 'part' : 'off';
};
const pad = (s, n) => String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s).padEnd(n);
let shown = 0;
for (const [key, title] of Object.entries(CATS)) {
  const list = rows.filter((r) => r.category === key);
  if (!list.length) continue;
  console.log(`\n${title}`);
  console.log(`  ${pad('Source', 38)} ${pad('Where', 12)} ${pad('Status', 15)} ${pad('Switch', 6)} ${pad('Free?', 9)} ${pad('Updates', 16)} Tested`);
  for (const r of list) { shown++; console.log(`  ${pad(r.name, 38)} ${pad(r.countries, 12)} ${pad(`${ICON[r.status] ?? ''} ${r.status}`, 15)} ${pad(state(r), 6)} ${pad(r.cost, 9)} ${pad(r.frequency, 16)} ${r.tested}`); }
}
const count = rows.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
console.log(`\n${shown} sources: ${Object.entries(count).map(([k, v]) => `${v} ${k}`).join(' · ')}`);
console.log('Why each one is not integrated, its API, and automation rules: my-data/config/source-registry.yml (or --search <name>).');
if (q && rows.length <= 3) for (const r of rows) console.log(`\n${r.name}\n  accessible: ${r.accessible}\n  api/feed:   ${r.api}\n  cost:       ${r.cost}\n  automation: ${r.automation}\n  updates:    ${r.frequency}\n  note:       ${r.note || '-'}`);
