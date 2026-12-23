// board-jd.mjs — job descriptions (and the employer's own apply link, when the board has one) from three
// boards' public detail APIs. Free, no login. Used by enrich.mjs for postings the engine's fetch-jd.mjs cannot read.
//   Platsbanken (SE)  https://jobsearch.api.jobtechdev.se/ad/{id}
//   JustJoin.it (PL)  https://justjoin.it/api/candidate-api/offers/{slug}
//   NoFluffJobs (PL/CZ/...)  https://nofluffjobs.com/api/posting/{slug}
// Returns null for any other host or on any failure: a miss is "not read", never a made-up description.

const strip = (html) => String(html ?? '')
  .replace(/<(?:br|\/p|\/li|\/h\d|\/div)\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n').trim();
const httpsUrl = (u) => {
  const s = String(u ?? '').trim();
  if (!s) return '';
  try { const x = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : ''; } catch { return ''; }
};
async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json', 'user-agent': 'job-search-agent (public job detail)' } });
  if (!res.ok) return null;
  return res.json();
}

/** @returns {Promise<null | {text:string, applyUrl:string, board:string}>} */
export async function fetchBoardJd(url, fetchImpl = globalThis.fetch) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '');
  try {
    if (host === 'arbetsformedlingen.se') {
      const id = /\/annonser\/(\d+)/.exec(u.pathname)?.[1];
      if (!id) return null;
      const d = await getJson(`https://jobsearch.api.jobtechdev.se/ad/${id}`, fetchImpl);
      const text = [d?.headline, d?.description?.text, d?.salary_description].filter(Boolean).join('\n');
      return text ? { text, applyUrl: httpsUrl(d?.application_details?.url), board: 'platsbanken' } : null;
    }
    if (host === 'justjoin.it') {
      const slug = u.pathname.split('/').filter(Boolean).pop();
      const d = slug ? await getJson(`https://justjoin.it/api/candidate-api/offers/${encodeURIComponent(slug)}`, fetchImpl) : null;
      if (!d?.body) return null;
      const skills = (d.requiredSkills ?? []).map((s) => s.name).filter(Boolean);
      const langs = (d.languages ?? []).map((l) => `${l.code} ${l.level}`).join(', ');
      const text = [d.title, strip(d.body), skills.length ? `Required skills: ${skills.join(', ')}` : '', langs ? `Languages: ${langs}` : '', d.workplaceType ? `Work mode: ${d.workplaceType}` : ''].filter(Boolean).join('\n');
      return { text, applyUrl: httpsUrl(d.applyUrl), board: 'justjoin' };
    }
    if (host === 'nofluffjobs.com') {
      const slug = u.pathname.split('/').filter(Boolean).pop();
      const d = slug ? await getJson(`https://nofluffjobs.com/api/posting/${encodeURIComponent(slug)}`, fetchImpl) : null;
      if (!d) return null;
      const musts = (d.requirements?.musts ?? []).map((m) => m.value).filter(Boolean);
      const nices = (d.requirements?.nices ?? []).map((m) => m.value).filter(Boolean);
      const langs = (d.requirements?.languages ?? []).map((l) => `${l.code ?? l.type ?? ''} ${l.level ?? ''}`.trim()).filter(Boolean);
      const text = [d.title, strip(d.details?.description), musts.length ? `Required skills: ${musts.join(', ')}` : '', nices.length ? `Nice to have: ${nices.join(', ')}` : '', langs.length ? `Languages: ${langs.join(', ')}` : ''].filter(Boolean).join('\n');
      const ext = d.apply?.externalPortalLinks?.[0]?.url ?? d.apply?.externalPortalLinks?.[0];
      return text.length > 80 ? { text, applyUrl: httpsUrl(typeof ext === 'string' ? ext : ''), board: 'nofluffjobs' } : null;
    }
  } catch { return null; }
  return null;
}
