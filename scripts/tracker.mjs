#!/usr/bin/env node
// Pretty-print the application tracker as terminal tables.
//   node tracker.mjs <applications.md> [--raw] [--sort=score|date|num] [--no-color]
import { readFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const flag = (n) => args.includes(`--${n}`);
const sortBy = (args.find((a) => a.startsWith('--sort=')) || '--sort=score').split('=')[1];

if (!file || !existsSync(file)) {
  console.log('No tracker yet: it appears after your first evaluated job.');
  process.exit(0);
}
const text = readFileSync(file, 'utf8');
if (flag('raw')) { process.stdout.write(text); process.exit(0); }

const useColor = !flag('no-color') && process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const vlen = (s) => [...strip(s)].length;
const pad = (s, w) => s + ' '.repeat(Math.max(0, w - vlen(s)));
const trunc = (s, w) => ([...s].length > w ? [...s].slice(0, w - 1).join('') + '…' : s);

// ---- parse markdown table rows
const rows = [];
for (const line of text.split('\n')) {
  if (!line.startsWith('|')) continue;
  const cells = line.split('|').slice(1, -1).map((x) => x.trim());
  if (cells.length < 8 || cells[0] === '#' || /^-+$/.test(cells[0])) continue;
  const [num, date, company, role, score, status, pdf, report, ...notes] = cells;
  const note = notes.join('|');
  const parts = note.split(';').map((p) => p.trim()).filter(Boolean);
  const loc = (parts.find((p) => /^Location:/i.test(p)) || '').replace(/^Location:\s*/i, '');
  const type = /werkstudent|working student/i.test(note + role)
    ? 'Werkstudent'
    : /full-time/i.test(note) ? 'Full-time' : /intern/i.test(note + role) ? 'Intern' : '-';
  rows.push({
    num, date, company, role, status, pdf: pdf.includes('✅') ? '✅' : '-',
    rpt: (report.match(/reports\/(\d+)-/) || [])[1] || '',
    score: parseFloat(score) || 0, scoreRaw: score, type, loc: loc || '-',
    parts: parts.filter((p) => !/^Location:/i.test(p)),
  });
}
if (!rows.length) { console.log('Tracker is empty.'); process.exit(0); }

rows.sort((a, b) =>
  sortBy === 'date' ? b.date.localeCompare(a.date) :
  sortBy === 'num' ? Number(a.num) - Number(b.num) : b.score - a.score || Number(a.num) - Number(b.num));

const scoreCell = (r) => {
  const s = r.score.toFixed(1);
  if (r.score >= 4.0) return c('1;32', `${s} ★`);
  if (r.score >= 3.5) return c('33', s);
  return c('31', s);
};
const statusColor = { Evaluated: '36', Applied: '34', Interview: '35', Offer: '1;32', Hired: '1;32', Rejected: '31', SKIP: '90', Discarded: '90' };
const filesCell = (r) => (r.pdf === '✅' ? 'CV ✓ ' : 'CV - ') + (r.rpt ? 'R' + r.rpt : 'R-');
const statusCell = (r) => c(statusColor[r.status] || '0', r.status);

function table(headers, data, maxes) {
  const w = headers.map((h, i) => Math.min(maxes[i] || 99, Math.max(vlen(h), ...data.map((r) => vlen(r[i])))));
  const fit = (s, i) => (vlen(s) > w[i] ? trunc(strip(s), w[i]) : s);
  const line = (l, m, r) => c('90', l + w.map((x) => '─'.repeat(x + 2)).join(m) + r);
  const bar = c('90', '│');
  const row = (cells) => bar + cells.map((s, i) => ' ' + pad(fit(s, i), w[i]) + ' ').join(bar) + bar;
  const out = [line('┌', '┬', '┐'), row(headers.map((h) => c('1', h))), line('├', '┼', '┤')];
  data.forEach((r) => out.push(row(r)));
  out.push(line('└', '┴', '┘'));
  return out.join('\n');
}

const cols = process.stdout.columns || 120;
const wide = cols >= 120;

console.log('\n' + c('1', 'Applications') + c('90', `  ${rows.length} total · sorted by ${sortBy}`) + '\n');

// ---- view 1: overview
console.log(table(
  wide ? ['#', 'Score', 'Company', 'Role', 'Type', 'Location', 'Files', 'Status', 'Date']
       : ['#', 'Score', 'Company', 'Role', 'Status'],
  rows.map((r) => wide
    ? [r.num, scoreCell(r), r.company, r.role, r.type, r.loc, filesCell(r), statusCell(r), r.date]
    : [r.num, scoreCell(r), r.company, r.role, statusCell(r)]),
  wide ? [3, 7, 18, 32, 11, 20, 10, 10, 10] : [3, 7, 16, Math.max(16, cols - 50), 10],
));
console.log(c('90', ' ★ = 4.0 or higher (worth applying) · below 4.0 is not recommended unless you have a reason\n'));

// ---- view 2: status counts
const counts = {};
rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
console.log(table(['Status', 'Count'], Object.entries(counts).map(([s, n]) => [c(statusColor[s] || '0', s), String(n)]), [14, 6]));

// ---- view 3: notes per row, wrapped
console.log('\n' + c('1', 'Notes') + '\n');
const width = Math.min(cols, 110) - 6;
for (const r of rows) {
  console.log(`${c('1', '#' + r.num)} ${r.company} ${c('90', '· ' + r.role)}`);
  let cur = '  ';
  for (const p of r.parts) {
    const piece = '• ' + p;
    if (vlen(cur) + vlen(piece) + 2 > width && cur.trim()) { console.log(cur); cur = '  '; }
    cur += (cur.trim() ? '  ' : '') + piece;
  }
  if (cur.trim()) console.log(cur);
  console.log();
}
