// lib.mjs — shared helpers for the European search scripts (free: no network, no Claude tokens).
// Everything here is read-only over engine/ and writes only under my-data/data/ and my-data/data/cache/.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..', '..');
export const ENGINE = join(ROOT, 'engine');
export const DATA = process.env.JOBS_DATA_DIR ? resolve(process.env.JOBS_DATA_DIR) : join(ROOT, 'my-data');
export const EUROPE_YML = process.env.EUROPE_YML || join(DATA, 'config', 'europe.yml');
export const COMPANIES_YML = process.env.EUROPE_COMPANIES_YML || join(DATA, 'config', 'europe-companies.yml');
export const CACHE = join(DATA, 'data', 'cache');
export const GENERATED_PORTALS = join(CACHE, 'portals.europe.yml');
export const GENERATED_META = join(CACHE, 'portals.europe.meta.json');
export const INDEX_TSV = join(DATA, 'data', 'europe-index.tsv');

const requireFromEngine = createRequire(join(ENGINE, 'package.json'));
export const yaml = requireFromEngine('js-yaml');

export const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
export const ensureDir = (p) => mkdirSync(p, { recursive: true });
export const loadYamlText = (t) => (/^\s*[^#\s]/m.test(String(t ?? '')) ? yaml.load(String(t)) ?? null : null);
export const loadYamlFile = (p) => loadYamlText(read(p));

/** Strip accents and lowercase: "Zürich" -> "zurich". */
export const fold = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function loadEurope(file = EUROPE_YML) {
  const cfg = loadYamlFile(file);
  if (!cfg || !cfg.countries) throw new Error(`europe.yml missing or has no countries: ${file}`);
  for (const [code, pack] of Object.entries(cfg.countries)) {
    pack.code = code;
    pack.cities ??= [];
    pack.aliases ??= [];
    pack.title_terms ??= [];
    pack.sources ??= [];
    pack.companies ??= [];
    pack.languages ??= [];
  }
  cfg.settings ??= {};
  cfg.shared_sources ??= [];
  cfg.remote_regions ??= ['Europe', 'EU', 'EMEA'];
  cfg.provider_kinds ??= {};
  return cfg;
}

/**
 * Parse the country selection.
 *   no flag            -> ['DE']   (Germany, exactly as today)
 *   --countries NL,SE  -> ['NL','SE']
 *   --europe           -> every pack with default_europe !== false
 * Throws on an unknown code so a typo never silently searches nothing.
 */
export function parseSelection(args, cfg) {
  const codes = Object.keys(cfg.countries);
  const eu = args.includes('--europe');
  const i = args.findIndex((a) => a === '--countries' || a.startsWith('--countries='));
  let picked = null;
  if (i >= 0) {
    const raw = args[i].includes('=') ? args[i].split('=')[1] : args[i + 1];
    if (!raw || raw.startsWith('--')) throw new Error('--countries needs a list, for example --countries NL,SE');
    picked = raw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    const bad = picked.filter((c) => !codes.includes(c));
    if (bad.length) throw new Error(`unknown country code(s): ${bad.join(', ')}. Known: ${codes.join(' ')}`);
  }
  if (eu && picked) throw new Error('use either --europe or --countries, not both');
  if (eu) return codes.filter((c) => cfg.countries[c].default_europe !== false);
  if (picked) return [...new Set(picked)];
  return ['DE'];
}

export const isGermanyOnly = (sel) => sel.length === 1 && sel[0] === 'DE';

/** Names a country can appear under in free text (name + aliases), original spelling. */
export const countryTerms = (pack) => [pack.name, ...(pack.aliases ?? [])];
