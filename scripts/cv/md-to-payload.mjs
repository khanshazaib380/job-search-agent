#!/usr/bin/env node
// md-to-payload.mjs — turns a CV markdown file in the shape of my-data/cv.md / cv-versions/*.md into the JSON
// payload the engine's build-cv-html.mjs renders with the v2 template. No Claude, no tokens: it is the
// deterministic baseline used to check the CV generator against the PDFs in my-data/documents/.
//
//   node scripts/cv/md-to-payload.mjs my-data/cv-versions/full-time.md > payload.json
//
// Mapping (the same one Claude is told to follow in modes/_custom.md "CV layout"):
//   title line -> candidate.title; italic stack line -> interests[0]; "**Work status:**|**Availability:**" line -> awards[0]
//   Skills -> skills (incl. Languages); Experience -> experience; Projects -> projects; Education -> education;
//   Certifications -> certifications.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROFILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'my-data', 'config', 'profile.yml');
const NAME = (readFileSync(PROFILE, 'utf8').match(/^\s*full_name:\s*["']?([^"'\n]+?)["']?\s*$/m) || [])[1];
if (!NAME) throw new Error('candidate.full_name missing in my-data/config/profile.yml');

const md = readFileSync(process.argv[2], 'utf8');
const lines = md.split('\n');
const strip = (s) => s.replace(/\*\*/g, '').replace(/(^|[^*])\*([^*]+)\*/g, '$1$2').trim();
const section = (name) => {
  const i = lines.findIndex((l) => l.trim().toLowerCase() === `## ${name}`.toLowerCase());
  if (i < 0) return [];
  const out = [];
  for (let j = i + 1; j < lines.length && !/^## /.test(lines[j]); j++) out.push(lines[j]);
  return out;
};
const title = strip((lines.find((l) => /^\*\*.+\*\*$/.test(l.trim())) || '').trim());
const stackIdx = lines.findIndex((l) => /^\*\*.+\*\*$/.test(l.trim())) + 1;
const stack = (lines[stackIdx] || '').trim();
const contact = lines.find((l) => /\|/.test(l) && /@/.test(l)) || '';
const [location, phone, email, linkedin] = contact.split('|').map((s) => s.trim());
const statusLine = lines.find((l) => /^\*\*(Work status|Availability):\*\*/.test(l.trim())) || '';
const sm = statusLine.match(/^\*\*(Work status|Availability):\*\*\s*(.+)$/);

const summary = section('Summary').join(' ').replace(/\s+/g, ' ').trim();
const skills = section('Skills').filter((l) => l.startsWith('- ')).map((l) => {
  const m = l.match(/^- \*\*(.+?):\*\*\s*(.+)$/);
  return { category: m[1], items: m[2].split(/,\s*(?![^()]*\))/).map((s) => s.trim()) , items_text: m[2] };
});
const experience = [];
let cur = null;
for (const l of section('Professional Experience')) {
  const h = l.match(/^### (.+?) — (.+)$/);
  if (h) { cur = { company: h[1], location: h[2], role: '', dates: '', context: '', bullets: [] }; experience.push(cur); continue; }
  if (!cur) continue;
  if (/^\*\*.+\*\*$/.test(l.trim())) cur.role = strip(l);
  else if (/^\d\d\/\d{4} – \d\d\/\d{4}$/.test(l.trim())) cur.dates = l.trim();
  else if (/^\*.+\*$/.test(l.trim())) cur.context = l.trim().slice(1, -1);
  else if (l.startsWith('- ')) cur.bullets.push(l.slice(2).trim());
}
const plain = (t) => t.replace(/\*\*/g, '').replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '$1');
const projects = section('Projects').filter((l) => l.startsWith('- ')).map((l) => {
  const m = l.match(/^- \*\*(.+?):\*\* (.+)$/);
  const first = m[2].match(/^\*\*(.+?)\*\*(?: \*?\((.+?)\)\*?)?(.*)$/) || m[2].match(/^\*\*(.+?)\*\*(.*)$/);
  const hasTech = first.length === 4;
  return { badge: m[1], name: first[1], tech: hasTech ? first[2] || '' : '', description: plain(hasTech ? first[3] : first[2]) };
});
const education = section('Education').filter((l) => l.startsWith('- ')).map((l) => {
  const m = l.match(/^- \*\*(.+?):\*\* (.+?) – ([^–]+?)(?: – (.+))?$/);
  const [, label, degree, inst, note] = m;
  const cut = inst.lastIndexOf(',');
  return { year: label, title: degree, org: cut < 0 ? inst : inst.slice(0, cut), location: cut < 0 ? '' : inst.slice(cut + 1).trim(), description: note ? ` – ${note}` : '' };
});
const certifications = (section('Certifications and Training').find((l) => l.startsWith('- ')) || '').slice(2).split(' · ').map((s) => {
  const m = s.match(/^\*\*(.+?)\*\* – (.+)$/);
  return { title: m[1], org: m[2].trim() };
});

process.stdout.write(JSON.stringify({
  lang: 'en', page_format: 'a4',
  candidate: { name: NAME, title, phone, email, linkedin: { url: `https://${linkedin}`, display: linkedin }, location },
  interests: stack ? [stack] : [],
  awards: sm ? [{ title: sm[1], org: sm[2] }] : [],
  summary, skills: skills.map((s) => ({ category: s.category, items: s.items_text })), experience, projects, education, certifications,
}, null, 2));
