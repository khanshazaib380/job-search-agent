// fx.mjs — currency and pay-period normalisation for advertised salaries.
// Rates: the European Central Bank's free daily reference file (no key, no account), cached 24 h.
// Without network and without a cache the EUR estimate is left out; the advertised figure is always kept.
import { writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CACHE, read, ensureDir } from './lib.mjs';

export const ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
const RATES_FILE = join(CACHE, 'ecb-rates.json');

/** Parse the ECB XML into { date, rates: { CHF: 0.93, ... } } (units of currency per 1 EUR). */
export function parseEcbXml(xml) {
  const date = /<Cube\s+time=['"]([\d-]+)['"]/.exec(xml)?.[1] ?? '';
  const rates = { EUR: 1 };
  for (const m of xml.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) rates[m[1]] = Number(m[2]);
  return Object.keys(rates).length > 1 ? { date, rates } : null;
}

export async function loadRates({ cacheHours = 24, fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  ensureDir(CACHE);
  if (existsSync(RATES_FILE)) {
    const fresh = now - statSync(RATES_FILE).mtimeMs < cacheHours * 3600_000;
    try {
      const cached = JSON.parse(read(RATES_FILE));
      if (fresh && cached?.rates) return { ...cached, source: 'cache' };
    } catch { /* refetch */ }
  }
  try {
    const res = await fetchImpl(ECB_URL, { signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'job-search-agent fx (ECB reference rates)' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = parseEcbXml(await res.text());
    if (!parsed) throw new Error('no rates in response');
    writeFileSync(RATES_FILE, JSON.stringify(parsed));
    return { ...parsed, source: 'ecb' };
  } catch {
    try {
      const stale = JSON.parse(read(RATES_FILE));
      if (stale?.rates) return { ...stale, source: 'stale-cache' };
    } catch { /* none */ }
    return { date: '', rates: { EUR: 1 }, source: 'none' };
  }
}

/** Amount in `currency` -> EUR, or null when the rate is unknown. */
export function toEur(amount, currency, rates) {
  const r = rates?.[String(currency ?? '').toUpperCase()];
  return Number.isFinite(amount) && r > 0 ? amount / r : null;
}

/**
 * Decide the pay period of an advertised figure.
 *   stated   the text said so ("per month", "/hour", "pro Jahr")
 *   inferred from the size of the number in EUR (< 250 hourly, < 12,000 monthly, otherwise annual)
 * Inferred periods are always labelled as such: a posting that does not say is not guessed silently.
 */
export function inferPeriod(amountEur, statedPeriod) {
  if (statedPeriod) return { period: statedPeriod, how: 'stated' };
  if (!Number.isFinite(amountEur)) return { period: 'unknown', how: 'unknown' };
  if (amountEur < 250) return { period: 'hourly', how: 'inferred' };
  if (amountEur < 12_000) return { period: 'monthly', how: 'inferred' };
  return { period: 'annual', how: 'inferred' };
}

/** Hourly/monthly/annual -> annual EUR estimate. */
export function annualise(amountEur, period, { hoursPerYear = 1800 } = {}) {
  if (!Number.isFinite(amountEur)) return null;
  switch (period) {
    case 'annual': return amountEur;
    case 'monthly': return amountEur * 12;
    case 'weekly': return amountEur * 52;
    case 'daily': return amountEur * 220;
    case 'hourly': return amountEur * hoursPerYear;
    default: return null;
  }
}

const fmt = (n) => Math.round(n).toLocaleString('en-US');
/** "CHF 95,000-110,000 /yr (≈ €101,000-117,000 /yr)". Returns { display, eurMid } */
export function describeSalary({ min, max, currency, statedPeriod, rates, hoursPerYear }) {
  if (!Number.isFinite(min) && !Number.isFinite(max)) return { display: '', eurMid: null, period: '' };
  const lo = Number.isFinite(min) ? min : max;
  const hi = Number.isFinite(max) ? max : min;
  const cur = (currency || '').toUpperCase();
  const loEur = toEur(lo, cur, rates);
  const hiEur = toEur(hi, cur, rates);
  const { period, how } = inferPeriod(hiEur ?? (cur ? NaN : hi), statedPeriod);
  const unit = { annual: '/yr', monthly: '/mo', hourly: '/h', weekly: '/wk', daily: '/day', unknown: '' }[period];
  const adv = `${cur ? cur + ' ' : ''}${lo === hi ? fmt(lo) : `${fmt(lo)}-${fmt(hi)}`}${unit ? ' ' + unit : ''}${how === 'inferred' ? ' (period inferred)' : ''}`;
  let eurPart = '';
  let eurMid = null;
  if (cur && cur !== 'EUR' && loEur != null && hiEur != null) eurPart = ` ≈ €${loEur === hiEur ? fmt(loEur) : `${fmt(loEur)}-${fmt(hiEur)}`}${unit ? ' ' + unit : ''}`;
  if (loEur != null && hiEur != null) {
    const midAnnual = annualise((loEur + hiEur) / 2, period, { hoursPerYear });
    eurMid = midAnnual == null ? null : Math.round(midAnnual);
  }
  return { display: adv + eurPart, eurMid, period };
}
