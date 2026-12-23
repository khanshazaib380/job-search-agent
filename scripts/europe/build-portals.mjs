#!/usr/bin/env node
// build-portals.mjs — turns a country selection into a scan config. Free: no network, no Claude tokens.
//
//   node scripts/europe/build-portals.mjs --countries NL,SE      write my-data/data/cache/portals.europe.yml (+ .meta.json)
//   node scripts/europe/build-portals.mjs --europe
//   node scripts/europe/build-portals.mjs --countries NL --print  also print a summary
//
// No flag or --countries DE: nothing is generated and the base my-data/portals.yml is used as it is.
// The base file is never modified. Apify entries are never added; they are kept only when Germany is selected
// (exactly as the base file has them) and dropped otherwise.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DATA, GENERATED_PORTALS, GENERATED_META, COMPANIES_YML, yaml, read, ensureDir, loadEurope, parseSelection,
  isGermanyOnly, countryTerms, fold, loadYamlFile, loadYamlText, CACHE,
} from './lib.mjs';

const GENERIC_ALLOW = ['Remote', 'Europe', 'EMEA', 'EU', 'European Union', 'EEA'];
const PIPELINE_A = /werkstudent|working student|masterarbeit|hiwi|studentische/i;
const addUnique = (list, items) => {
  const seen = new Set(list.map((x) => fold(x)));
  for (const it of items) if (it && !seen.has(fold(it))) { list.push(it); seen.add(fold(it)); }
  return list;
};
const without = (list, items) => {
  const drop = new Set(items.map((x) => fold(x)));
  return list.filter((x) => !drop.has(fold(x)));
};

/** @returns {{portals: object, meta: object}} */
export function buildPortals(base, eu, selection, companiesByCountry = {}) {
  const selected = selection.map((c) => eu.countries[c]);
  const hasDE = selection.includes('DE');
  const others = selected.filter((p) => p.code !== 'DE');
  const out = structuredClone(base);
  const meta = { generated: new Date().toISOString(), selection, sources: {}, companies: {}, apify: hasDE ? 'as configured in portals.yml (Germany only)' : 'off' };

  // ---- title filter: add local-language terms; Pipeline A terms are Germany-only ----
  out.title_filter ??= { positive: [], negative: [] };
  out.title_filter.positive ??= [];
  if (!hasDE) out.title_filter.positive = out.title_filter.positive.filter((t) => !PIPELINE_A.test(t));
  addUnique(out.title_filter.positive, others.flatMap((p) => p.title_terms));
  addUnique(out.title_filter.positive, eu.settings?.extra_title_terms ?? []);

  // ---- location filter ----
  const lf = (out.location_filter ??= {});
  const names = selected.flatMap(countryTerms);
  const cities = others.flatMap((p) => p.cities);
  const unselectedEurope = Object.values(eu.countries).filter((p) => !selection.includes(p.code)).flatMap(countryTerms);
  if (hasDE) {
    lf.allow = addUnique([...(lf.allow ?? [])], [...names, ...cities]);
  } else {
    // Germany is not selected: drop the German home cities, keep only generic remote labels.
    lf.always_allow = [];
    lf.allow = addUnique(GENERIC_ALLOW.slice(), [...names, ...cities]);
  }
  lf.always_allow = addUnique([...(lf.always_allow ?? [])], hasDE ? [] : [...names, ...cities]);
  lf.block = addUnique(without(lf.block ?? [], names), unselectedEurope);
  // Remote roles must prove they are open to the selected countries (a bare "Remote" is not enough).
  lf.workplace_policy = {
    onsite_locations: addUnique([], [...cities, ...(hasDE ? ['Berlin'] : [])]),
    onsite_countries: selected.map((p) => p.name),
    remote_countries: selected.map((p) => p.name),
    remote_regions: eu.remote_regions,
  };
  out.max_posting_age_days = eu.settings.max_age_days ?? out.max_posting_age_days;

  // ---- sources ----
  const boards = [];
  const baseBoards = hasDE ? (base.job_boards ?? []) : [];
  for (const b of baseBoards) boards.push(b);
  const haveProvider = new Set(boards.map((b) => b.provider));
  const tag = (country, entry) => ({ ...structuredClone(entry), name: `[${country}] ${entry.name}` });
  for (const p of others) {
    for (const s of p.sources) {
      if (s.enabled === false) continue;
      const e = tag(p.code, s);
      boards.push(e);
      meta.sources[e.name] = { country: p.code, provider: s.provider };
    }
  }
  for (const s of eu.shared_sources) {
    if (s.enabled === false) continue;
    if (hasDE && haveProvider.has(s.provider) && ['arbeitnow', 'wttj', 'thehub'].includes(s.provider)) continue; // the base file already has it
    const e = tag('EU', s);
    boards.push(e);
    meta.sources[e.name] = { country: 'EU', provider: s.provider };
  }
  for (const b of baseBoards) meta.sources[b.name] = { country: 'DE', provider: b.provider };
  out.job_boards = boards;

  // ---- company boards: your own list stays; discovered European boards are added per selected country ----
  // The base list is German-office targets (targets.md), so it is used only when Germany is selected.
  const tracked = hasDE ? [...(base.tracked_companies ?? [])] : [];
  const seenKey = new Set(tracked.map((t) => fold(t.api || t.careers_url || t.name)));
  for (const p of others) {
    let n = 0;
    for (const t of companiesByCountry[p.code] ?? []) {
      const key = fold(t.api || t.careers_url || t.name);
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      tracked.push(t);
      n++;
    }
    meta.companies[p.code] = (companiesByCountry[p.code] ?? []).length;
  }
  // Multi-country company boards (europe.yml `global_companies`): the location filter keeps the selected countries.
  if (others.length) {
    for (const g of eu.global_companies ?? []) {
      if (g.enabled === false) continue;
      const key = fold(g.provider ? g.name : (g.api || g.careers_url || g.name)); // several entries can share one careers_url
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      tracked.push(structuredClone(g));
      meta.sources[g.name] = { country: 'EU', provider: 'company-board' };
    }
  }
  // Private parser scripts in my-data/local/ (a country pack's `parsers:` list): tracked-company style entries.
  for (const p of others) {
    for (const t of p.parsers ?? []) {
      if (t.enabled === false) continue;
      tracked.push({ ...structuredClone(t), name: `[${p.code}] ${t.name}` });
      meta.sources[`[${p.code}] ${t.name}`] = { country: p.code, provider: 'local_parser' };
    }
  }
  out.tracked_companies = tracked;
  return { portals: out, meta };
}

export function loadCompanies() {
  const raw = loadYamlFile(COMPANIES_YML);
  return raw && typeof raw === 'object' ? raw : {};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  try {
    const eu = loadEurope();
    const selection = parseSelection(args, eu);
    if (isGermanyOnly(selection)) {
      if (!args.includes('--emit-path')) console.log('Germany only: using my-data/portals.yml unchanged (nothing generated).');
      process.exit(0);
    }
    const base = loadYamlText(read(join(DATA, 'portals.yml'))) ?? {};
    const { portals, meta } = buildPortals(base, eu, selection, loadCompanies());
    ensureDir(CACHE);
    writeFileSync(GENERATED_PORTALS, `# GENERATED by scripts/europe/build-portals.mjs — do not edit (it is rebuilt on every run).\n# Selection: ${selection.join(', ')}\n` + yaml.dump(portals, { lineWidth: 140, noRefs: true }));
    writeFileSync(GENERATED_META, JSON.stringify(meta, null, 2));
    if (args.includes('--emit-path')) console.log(GENERATED_PORTALS);
    else if (args.includes('--print')) {
      console.log(`Selection: ${selection.join(', ')}`);
      console.log(`Sources: ${portals.job_boards.length} job boards, ${portals.tracked_companies.length} company boards`);
      console.log(`Wrote ${GENERATED_PORTALS}`);
    }
  } catch (e) {
    console.error(`europe: ${e.message}`);
    process.exit(2);
  }
}
