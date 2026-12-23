// signals.mjs — reads work-permit, relocation, language and work-mode statements out of posting text.
// Pure functions: no network, no files. Every result is "stated" or "unstated"; absence is never read as "no".
// Phrases are English plus the local languages of the supported countries. Each hit carries the quoted line.

import { fold } from './lib.mjs';

const clip = (text, i, len = 160) => text.slice(Math.max(0, i - 60), Math.min(text.length, i + len)).replace(/\s+/g, ' ').trim();
const NEGATION = /\b(no|not|without|never|kein|keine|keinen|geen|pas de|sans|ingen|inget|ikke|sin|senza|nao|não|brak|bez)\b/;

// ---- sponsorship -------------------------------------------------------------------------------
const SPONSOR_NO = [
  /\b(no|not|without|cannot|can't|unable to|do not|don't|does not|doesn't|won't|will not|not able to|not in a position to)\s+(?:be\s+)?(?:able\s+to\s+)?(?:offer\s+|provide\s+)?(?:visa\s+|work\s+(?:visa\s+|permit\s+)?)?sponsor(?:ship|ing)?\b/,
  /\bsponsorship\s+(?:is\s+)?(?:not|unavailable)\b/,
  /\b(unable|cannot|can't|not able)\s+to\s+(?:provide\s+|offer\s+)?(?:visa|work permit|immigration)\b/,
  /\bmust\s+(?:already\s+)?(?:have|hold|possess)\s+(?:the\s+|an?\s+)?(?:valid\s+)?(?:eu\s+)?(?:right|permission|authori[sz]ation|work permit|work visa|work authori)/,
  /\b(?:valid|existing)\s+(?:eu\s+)?work\s+(?:permit|authori[sz]ation|visa)\s+(?:is\s+)?(?:required|needed|mandatory)/,
  /\bright to work in (?:the )?[a-z .]+ (?:is )?(?:required|mandatory)/,
  /\bkein(?:e|en)?\s+(?:visa|visum)(?:-?sponsoring|\s*unterst)/,
  /\bkeine\s+(?:arbeitserlaubnis|aufenthaltserlaubnis)\s+(?:vorhanden|moeglich)/,
  /\barbeitserlaubnis\s+(?:ist\s+)?(?:erforderlich|voraussetzung|notwendig)/,
  /\bgeen\s+(?:visum|visa)\s*(?:sponsoring|sponsor)/,
  /\bwerkvergunning\s+(?:is\s+)?(?:vereist|verplicht)/,
  /\bpas de\s+(?:sponsoring|parrainage)\s+(?:de\s+)?visa/,
  /\bautorisation de travail\s+(?:en|pour)\s+[a-z ]+\s+(?:est\s+)?(?:exig|requise|obligatoire)/,
  /\binget\s+visum\s*sponsring|\bingen\s+visumsponsring/,
  /\bhar\s+arbetstillstånd|\bm[åa]ste ha arbetstillstånd|\bm[åa]ste ha rätt att arbeta/,
  /\bperm[ií]so de trabajo\s+(?:en vigor\s+)?(?:es\s+)?(?:necesario|obligatorio|requerido)/,
  /\bsenza\s+sponsorizzazione|\bnon\s+(?:offriamo|forniamo)\s+(?:supporto|sponsorizzazione)\s+(?:per\s+)?(?:il\s+)?visto/,
  /\bnie\s+oferujemy\s+(?:sponsoringu|wsparcia)\s+(?:wizowego|wizy)/,
];
const SPONSOR_YES = [
  /\bvisa\s+sponsorship\s+(?:is\s+)?(?:available|provided|offered|possible|supported|included)/,
  /\b(?:we|company)\s+(?:will\s+|can\s+|do\s+|are\s+able to\s+|are happy to\s+)?(?:offer\s+|provide\s+)?sponsor(?:s|ing)?\s+(?:your\s+|a\s+)?(?:work\s+)?(?:visa|permit|work permit)/,
  /\b(?:offer|provide|provides|offers|including|incl\.?)\s+(?:visa|work permit|immigration)\s+(?:sponsorship|support|assistance|help)/,
  /\bsponsorship\s+(?:available|offered|provided|possible)/,
  /\b(?:visa|work permit|immigration)\s+(?:support|assistance)\b/,
  /\bhelp(?:ing)?\s+(?:you\s+)?(?:with\s+)?(?:your\s+)?(?:visa|work permit|relocation)/,
  /\beu\s+blue\s+card\s+(?:support|sponsorship)|\bblue card\b/,
  /\bkennismigrant|\bhighly skilled migrant\b|\brecognis?ed sponsor\b/,
  /\bvisa-?sponsoring\b|\bvisum-?sponsoring\b|\bunterst[üu]tzung\s+bei\s+(?:der\s+)?(?:visa|aufenthalts|arbeitsgenehmigung|arbeitserlaubnis)/,
  /\bsponsoring\s+de\s+visa|\bparrainage\s+de\s+visa|\bvisumsponsring|\bvisumsponsor\b/,
  /\bpatrocinio\s+de\s+visado|\bsponsorizzazione\s+(?:del\s+)?visto|\bsponsoring\s+wizowy/,
];
const RELOC_YES = [
  /\brelocation\s+(?:package|support|assistance|bonus|budget|allowance|help|benefit|services?|stipend|expenses|offered|available|provided)/,
  /\b(?:we|company)\s+(?:will\s+)?(?:offer|provide|cover|support)\s+(?:you\s+(?:with\s+)?)?(?:relocation|moving)/,
  /\bhelp\s+(?:you\s+)?(?:to\s+)?relocat/,
  /\b(?:relocation|umzug|umzugs|umzugskosten)\s*(?:-?\s*)?(?:paket|unterst[üu]tzung|zuschuss|hilfe|kostenerstattung)/,
  /\bverhuiskostenvergoeding|\bverhuisvergoeding|\bindemnit[ée]s? de (?:relocation|d[ée]m[ée]nagement)|\baide (?:à|au) (?:la )?(?:relocation|d[ée]m[ée]nagement)|\bflyttbidrag|\bflyttpaket|\bayuda (?:a la|para la) reubicaci[óo]n|\bpacchetto di relocation|\bpakiet relokacyjny/,
];
const EU_AUTH = [
  /\b(?:eu|european union|eea)\s+(?:work\s+)?(?:citizenship|citizen|passport|work\s+(?:permit|authori[sz]ation))\s*(?:is\s+)?(?:required|needed|only|mandatory)?/,
  /\bright to work in the (?:eu|european union|eea)\b/,
  /\b(?:citizen|national)s?\s+of\s+(?:an?\s+)?(?:eu|eea|european union)\s+(?:member\s+)?(?:state|country)/,
  /\beu\s*\/\s*eea\s+(?:citizens?|nationals?|residents?)/,
  /\b(?:eu|eea)\s+(?:citizens?|nationals?|residents?)\s+only\b/,
  /\bstaatsangeh[öo]rigkeit\s+(?:eines\s+)?(?:eu|eg)/,
  /\bressortissant\s+(?:de\s+l['’]?)?(?:ue|union europ[ée]enne)/,
];
const EU_AUTH_STRICT = /\b(eu|eea)\s+(citizens?|nationals?|residents?)\s+only\b|\bmust be an? (eu|eea) (citizen|national|resident)|\b(eu|european union|eea)\s+(citizenship|passport)\s+(is\s+)?(required|mandatory|needed)|\bright to work in the (eu|european union|eea)\b|\bvalid\s+(eu\s+)?work\s+permit/;
const RESIDENCY = [
  /\bmust\s+(?:be\s+)?(?:based|located|resident|residing|living)\s+in\s+([a-z .,&-]{3,40})/,
  /\b(?:residents?|residing)\s+(?:of|in)\s+([a-z .,&-]{3,40})\s+(?:only|required)/,
  /\bmust\s+(?:live|reside|work)\s+(?:in|from|within)\s+([a-z .,&-]{3,40})/,
  /\b(?:candidates?|applicants?)\s+(?:must\s+)?(?:be\s+)?(?:based|located|resident)\s+in\s+([a-z .,&-]{3,40})/,
  /\b([a-z .&-]{3,24})\s*[- ]?(?:based|resident|residents)\s+(?:candidates?|applicants?)\s+only\b/,
  /\bwohnsitz\s+in\s+([a-zäöüß .,-]{3,40})\s+(?:erforderlich|notwendig|voraussetzung)/,
];

function firstHit(text, patterns) {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) return { index: m.index, match: m[0], groups: m.slice(1) };
  }
  return null;
}

/** @returns {{sponsorship:'offers'|'no'|'unstated', relocation:'yes'|'unstated', eu_auth:'required'|'mentioned'|'unstated', residency:string, quote:{}}} */
export function detectPermit(textRaw) {
  const raw = String(textRaw ?? '');
  const text = fold(raw).replace(/[’‘`]/g, "'");
  const quote = {};
  let sponsorship = 'unstated';
  const no = firstHit(text, SPONSOR_NO);
  if (no) { sponsorship = 'no'; quote.sponsorship = clip(raw.length === text.length ? raw : text, no.index); }
  else {
    const yes = firstHit(text, SPONSOR_YES);
    if (yes) {
      const before = text.slice(Math.max(0, yes.index - 40), yes.index);
      if (!NEGATION.test(before)) { sponsorship = 'offers'; quote.sponsorship = clip(text, yes.index); }
    }
  }
  let relocation = 'unstated';
  const rel = firstHit(text, RELOC_YES);
  if (rel && !NEGATION.test(text.slice(Math.max(0, rel.index - 30), rel.index))) { relocation = 'yes'; quote.relocation = clip(text, rel.index); }
  let eu_auth = 'unstated';
  const eu = firstHit(text, EU_AUTH);
  if (eu) {
    eu_auth = EU_AUTH_STRICT.test(text.slice(Math.max(0, eu.index - 40), eu.index + eu.match.length + 60)) ? 'required' : 'mentioned';
    quote.eu_auth = clip(text, eu.index);
  }
  let residency = 'unstated';
  const res = firstHit(text, RESIDENCY);
  if (res) {
    const where = String(res.groups.find(Boolean) ?? '').trim().replace(/\s+(?:and|or|to|with|for|at|as)\b.*$/, '').replace(/[.,]$/, '');
    if (where && where.length >= 3) { residency = where; quote.residency = clip(text, res.index); }
  }
  return { sponsorship, relocation, eu_auth, residency, quote };
}

// ---- languages ---------------------------------------------------------------------------------
export const LANGUAGES = {
  de: ['german', 'deutsch', 'deutschkenntnisse'], nl: ['dutch', 'nederlands', 'nederlandse'], fr: ['french', 'francais', 'français'],
  sv: ['swedish', 'svenska'], da: ['danish', 'dansk'], no: ['norwegian', 'norsk'], fi: ['finnish', 'suomi', 'suomen kieli'],
  es: ['spanish', 'espanol', 'español', 'castellano'], it: ['italian', 'italiano'], pt: ['portuguese', 'portugues', 'português'],
  pl: ['polish language', 'polish (', 'polski', 'jezyk polski', 'język polski'], cs: ['czech', 'cestina', 'čeština', 'cesky', 'česky'],
};
const REQUIRED_CUE = /\b(fluent|fluency|native|mother tongue|c1|c2|b2|required|mandatory|must|proficien|business[- ]level|business fluent|very good|excellent|strong|advanced|verhandlungssicher|flie(?:ss|ß)end|muttersprach|sehr gute|vereist|verplicht|vloeiend|obligatoire|courant|exig|bilingue|krävs|flytande|kræves|flydende|requerido|imprescindible|fluido|richiesto|madrelingua|wymagan|biegl|vyžadov|plynul|exigido|obrigat)/;
const PLUS_CUE = /\b(plus|nice to have|nice-to-have|advantage|advantageous|beneficial|desirable|preferred|asset|von vorteil|w[üu]nschenswert|ist ein plus|een pre|een plus|un plus|un atout|merit|meriterande|fordel|en fordel|deseable|valorable|gradito|mile widziane|výhodou|vyhodou|diferencial|vantagem)/;
const NOT_REQUIRED = /\b(no|not|without|kein|keine|geen|pas de|sans|ingen|sin|senza|nao|não|nie)\s+(?:[a-z]+\s+){0,3}(?:required|needed|necessary|erforderlich|n[öo]tig|vereist|n[ée]cessaire|n[öo]dv[äa]ndig|requerido|richiesto|wymagan)|\b(?:is|are)\s+not\s+(?:required|needed|necessary)\b|\bnot\s+(?:a\s+)?(?:requirement|must)\b/;

/** @returns {Array<{lang:string, level:'required'|'plus'|'not_required'|'mentioned', quote:string}>} */
export function detectLanguages(textRaw) {
  // Judge each clause on its own: "German required. Dutch is a plus." must not mix the two cues.
  const clauses = fold(textRaw).split(/[.;!?\n•|]+|\s[-–—]\s/).map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const rank = { required: 3, plus: 2, not_required: 1, mentioned: 0 };
  const out = [];
  for (const [lang, names] of Object.entries(LANGUAGES)) {
    let best = null;
    for (const clause of clauses) {
      for (const name of names) {
        const n = fold(name);
        let from = 0;
        for (;;) {
          const i = clause.indexOf(n, from);
          if (i < 0) break;
          from = i + n.length;
          const ok = (i === 0 || !/[a-z]/.test(clause[i - 1])) && !/[a-z]/.test(clause[i + n.length] ?? ' ');
          if (!ok) continue;
          let level = 'mentioned';
          if (NOT_REQUIRED.test(clause)) level = 'not_required';
          else if (PLUS_CUE.test(clause)) level = 'plus';
          else if (REQUIRED_CUE.test(clause)) level = 'required';
          if (!best || rank[level] > rank[best.level]) best = { lang, level, quote: clause.slice(0, 200) };
        }
      }
    }
    if (best) out.push(best);
  }
  return out;
}

const STOP = {
  en: /\b(and|the|with|you|your|we|our|for|are|will|have|this|that|of|to|in|is)\b/g,
  de: /\b(und|der|die|das|mit|für|sie|wir|ihre|deine|bei|oder|eine|einen|auch|von|zu|im|ist)\b/g,
  nl: /\b(en|het|een|van|voor|met|jij|je|wij|onze|bij|ook|naar|als|niet|zijn|dat)\b/g,
  fr: /\b(et|le|la|les|des|pour|avec|vous|votre|nous|notre|dans|une|est|sur|au|aux|que)\b/g,
  sv: /\b(och|att|det|som|för|med|är|vi|du|en|ett|på|av|till|har|inte)\b/g,
  da: /\b(og|at|det|som|for|med|er|vi|du|en|et|på|af|til|har|ikke)\b/g,
  es: /\b(y|el|la|los|las|de|para|con|que|en|una|un|es|por|nuestro|tu)\b/g,
  it: /\b(e|il|la|le|di|per|con|che|in|una|un|è|nostro|tuo|sei)\b/g,
  pt: /\b(e|o|a|os|as|de|para|com|que|em|uma|um|é|nosso|seu)\b/g,
  pl: /\b(i|w|z|na|do|dla|się|jest|oraz|nasz|nie|to|że)\b/g,
};
/** Language the posting is written in, from stopword counts. '' when unclear (short text). */
export function postingLanguage(textRaw) {
  const text = fold(textRaw).slice(0, 4000);
  if (text.split(' ').length < 60) return '';
  const scores = Object.entries(STOP).map(([l, re]) => [l, (text.match(re) ?? []).length]).sort((a, b) => b[1] - a[1]);
  const [top, second] = scores;
  return top[1] >= 15 && top[1] > second[1] * 1.4 ? top[0] : '';
}

// ---- work mode -----------------------------------------------------------------------------------
export function detectWorkplace({ location = '', title = '', text = '' }) {
  const hay = fold(`${location} | ${title}`);
  const body = fold(text).slice(0, 6000);
  const mode = (s) => {
    if (/\bhybrid|\bhybride\b|\bhybrid(?:es)? arbeiten\b/.test(s)) return 'hybrid';
    if (/\bfully remote|\b100% remote|\bremote\b|\bhomeoffice\b|\bhome office\b|\bteletrabajo\b|\btélétravail\b|\btelewerk|\bremoto\b|\bzdalnie\b|\bdistans\b/.test(s)) return 'remote';
    if (/\bon[- ]?site\b|\bvor ort\b|\bin[- ]office\b|\bpresencial\b|\bsur site\b/.test(s)) return 'onsite';
    return '';
  };
  let workplace = mode(hay);
  let from = workplace ? 'listing' : '';
  if (!workplace) { workplace = mode(body); from = workplace ? 'description' : ''; }
  let remote_scope = '';
  if (workplace === 'remote' || workplace === 'hybrid') {
    const s = `${hay} ${body}`;
    if (/\bworldwide\b|\banywhere\b|\bglobal(?:ly)?\b/.test(hay)) remote_scope = 'worldwide';
    else if (/\b(europe|european union|eu|eea|emea)\b/.test(hay)) remote_scope = 'eu-wide';
    else if (/\bremote\b[^|]{0,30}\b(europe|eu|eea|emea)\b|\b(europe|eu|eea|emea)\b[^|]{0,30}\bremote\b/.test(s) && /\b(europe|european union|eea|emea|\beu\b)/.test(body)) remote_scope = 'eu-wide';
    else remote_scope = 'unknown';
  }
  return { workplace: workplace || 'unknown', workplace_from: from, remote_scope };
}

export function detectYears(textRaw) {
  const text = fold(textRaw);
  const vals = [];
  for (const m of text.matchAll(/(\d{1,2})\s*(?:\+|plus)?\s*(?:-|to|bis|a)?\s*(\d{1,2})?\s*(?:\+)?\s*(?:years?|yrs?|jahre?n?|jaar|ans|ar|anos|anni|lat)\b[^.]{0,40}\b(?:experience|erfahrung|ervaring|exp[ée]rience|erfarenhet|experiencia|esperienza|doswiadczenia)/g)) vals.push(Number(m[1]));
  for (const m of text.matchAll(/(?:experience|erfahrung|ervaring|exp[ée]rience|erfarenhet|experiencia|esperienza)[^.]{0,30}?(\d{1,2})\s*\+?\s*(?:years?|jahre|jaar|ans|ar|anos|anni)/g)) vals.push(Number(m[1]));
  const sane = vals.filter((n) => n >= 1 && n <= 20);
  return sane.length ? Math.min(...sane) : null;
}
