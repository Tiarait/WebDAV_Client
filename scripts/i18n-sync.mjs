#!/usr/bin/env node
/**
 * i18n maintenance:
 *   node scripts/i18n-sync.mjs audit    — report used / missing / unused keys
 *   node scripts/i18n-sync.mjs sync     — rebuild catalogs, apply patches, prune unused
 *   node scripts/i18n-sync.mjs rebuild  — fix pred/extras merge (no prune)
 *   node scripts/i18n-sync.mjs prune    — remove unused keys only
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const uiSrc = path.join(root, 'packages/ui/src');
const langDir = path.join(uiSrc, 'lang');
const patchesDir = path.join(root, 'scripts/i18n-patches');
const extrasPath = path.join(uiSrc, 'i18n/extras.ts');

const LOCALES = [
  'bg', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'nl', 'pl', 'pt', 'uk', 'ru', 'vi', 'zh',
];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  const sorted = Object.fromEntries(
    Object.entries(data).sort(([a], [b]) => a.localeCompare(b, 'en')),
  );
  fs.writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
}

function hasCyrillic(text) {
  return /[\u0400-\u04FF]/.test(text);
}

/** Parse EXTRA_MESSAGES from extras.ts (no TS eval). */
function parseExtrasTs() {
  if (!fs.existsSync(extrasPath)) return {};
  const src = fs.readFileSync(extrasPath, 'utf8');
  const out = {};
  const blockRe = /\n  ([a-z]{2}): \{/g;
  const starts = [];
  let m;
  while ((m = blockRe.exec(src))) {
    starts.push({ loc: m[1], bodyStart: m.index + m[0].length, blockStart: m.index });
  }
  for (let i = 0; i < starts.length; i++) {
    const { loc, bodyStart } = starts[i];
    const end =
      i + 1 < starts.length ? starts[i + 1].blockStart : src.indexOf('\n};', bodyStart);
    const block = src.slice(bodyStart, end);
    const entries = {};
    const pairRe =
      /(?:^|\n)\s*(?:'((?:\\'|[^'])*)'|([A-Za-z][\w]*))\s*:\s*(?:'((?:\\'|[^'])*)'|"((?:\\"|[^"])*)"|`((?:\\`|[^`])*)`)/gm;
    let p;
    while ((p = pairRe.exec(block))) {
      const key = (p[1] ?? p[2]).replace(/\\'/g, "'");
      const value = (p[3] ?? p[4] ?? p[5] ?? '').replace(/\\'/g, "'").replace(/\\"/g, '"');
      if (key && value !== undefined) entries[key] = value;
    }
    out[loc] = entries;
  }
  return out;
}

function loadPatches() {
  const patches = {};
  if (!fs.existsSync(patchesDir)) return patches;
  for (const loc of LOCALES) {
    const file = path.join(patchesDir, `${loc}.json`);
    if (fs.existsSync(file)) patches[loc] = readJson(file);
  }
  const newKeysPath = path.join(root, 'scripts/i18n-new-keys.json');
  if (fs.existsSync(newKeysPath)) {
    const newKeys = readJson(newKeysPath);
    for (const [loc, entries] of Object.entries(newKeys)) {
      patches[loc] = { ...(patches[loc] ?? {}), ...entries };
    }
  }
  return patches;
}

function walkDir(dir, files = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'lang') continue;
      walkDir(full, files);
    } else if (/\.(vue|ts|js)$/.test(name)) {
      files.push(full);
    }
  }
  return files;
}

/** Collect translation keys referenced from UI source. */
function collectUsedKeys() {
  const used = new Set();
  const files = walkDir(uiSrc);
  const tRe = /\bt\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
  // Settings / palette metadata keys (not always wrapped in t()).
  const metaRe = /(?:labelKey|descKey|titleKey):\s*(['"`])((?:\\.|(?!\1).)*)\1/g;

  for (const file of files) {
    if (file.includes('/i18n/extras.ts')) continue;
    const src = fs.readFileSync(file, 'utf8');
    for (const re of [tRe, metaRe]) {
      let m;
      while ((m = re.exec(src))) {
        const key = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"');
        // Skip import-like paths; allow normal copy with slashes (e.g. and/or, size/folder).
        if (
          !key ||
          key.startsWith('.') ||
          /\.(?:ts|js|vue|mjs|cjs|json)(?:$|[?#])/.test(key)
        ) {
          continue;
        }
        used.add(key);
      }
    }
  }
  return used;
}

function loadCatalogs() {
  const catalogs = {};
  for (const loc of LOCALES) {
    catalogs[loc] = readJson(path.join(langDir, `${loc}.json`));
  }
  return catalogs;
}

function rebuild() {
  const extras = parseExtrasTs();
  const catalogs = loadCatalogs();
  const enExtras = extras.en ?? {};
  if (!Object.keys(enExtras).length) {
    console.log('No extras.ts — skipping rebuild (catalogs are source of truth)');
    return;
  }
  const enAll = catalogs.en;
  const predKeys = new Set(Object.keys(enAll).filter((k) => !(k in enExtras)));

  for (const loc of LOCALES) {
    const cur = catalogs[loc];
    const out = {};
    const locExtras = extras[loc] ?? {};

    for (const k of predKeys) {
      if (loc === 'en') {
        out[k] = enAll[k];
        continue;
      }
      const val = cur[k];
      if (loc === 'ru' || loc === 'uk') {
        out[k] = val ?? enAll[k];
      } else if (val && !hasCyrillic(val)) {
        out[k] = val;
      } else {
        out[k] = enAll[k];
      }
    }

    for (const [k, enVal] of Object.entries(enExtras)) {
      if (loc === 'en') out[k] = enVal;
      else if (locExtras[k]) out[k] = locExtras[k];
      else {
        const val = cur[k];
        if (val && val !== enVal && !hasCyrillic(val)) out[k] = val;
        else out[k] = enVal;
      }
    }

    writeJson(path.join(langDir, `${loc}.json`), out);
  }
  console.log('Rebuilt lang/*.json from pred + extras.ts');
}

function applyPatches() {
  const patches = loadPatches();
  const used = collectUsedKeys();
  let applied = 0;
  for (const loc of LOCALES) {
    const patch = patches[loc];
    if (!patch) continue;
    const file = path.join(langDir, `${loc}.json`);
    const catalog = readJson(file);
    let count = 0;
    for (const [key, val] of Object.entries(patch)) {
      if (!used.has(key)) continue;
      catalog[key] = val;
      count++;
    }
    writeJson(file, catalog);
    applied += count;
    console.log(`${loc}: applied ${count} patch keys`);
  }
  console.log(`Applied ${applied} patch entries total`);
}

function prune() {
  const used = collectUsedKeys();
  const catalogs = loadCatalogs();
  let totalRemoved = 0;

  for (const loc of LOCALES) {
    const next = {};
    let removed = 0;
    for (const [key, val] of Object.entries(catalogs[loc])) {
      if (used.has(key)) next[key] = val;
      else removed++;
    }
    totalRemoved += removed;
    writeJson(path.join(langDir, `${loc}.json`), next);
    console.log(`${loc}: removed ${removed} unused, kept ${Object.keys(next).length}`);
  }
  console.log(`Total removed: ${totalRemoved}`);
}

function audit() {
  const catalogs = loadCatalogs();
  const used = collectUsedKeys();
  const en = catalogs.en;

  const missingUsed = [...used].filter((k) => !en[k]).sort();
  const unusedInJson = Object.keys(en).filter((k) => !used.has(k)).sort();

  console.log('=== i18n audit ===');
  console.log(`Used keys in source: ${used.size}`);
  console.log(`en.json keys: ${Object.keys(en).length}`);
  console.log(`Used but missing from EN: ${missingUsed.length}`);
  if (missingUsed.length) console.log(missingUsed.join('\n'));
  console.log(`Unused in en.json: ${unusedInJson.length}`);

  for (const loc of LOCALES) {
    if (loc === 'en') continue;
    const missing = [...used].filter((k) => !catalogs[loc][k]).length;
    const untranslated = [...used].filter((k) => catalogs[loc][k] === en[k]).length;
    console.log(`${loc}: missing=${missing}, same-as-en=${untranslated}`);
  }
}

function sync() {
  rebuild();
  applyPatches();
  prune();
  audit();
}

const cmd = process.argv[2] ?? 'audit';
if (cmd === 'audit') audit();
else if (cmd === 'sync') sync();
else if (cmd === 'rebuild') rebuild();
else if (cmd === 'apply-patches') applyPatches();
else if (cmd === 'prune') prune();
else {
  console.error('Usage: node scripts/i18n-sync.mjs [audit|sync|rebuild|apply-patches|prune]');
  process.exit(1);
}
