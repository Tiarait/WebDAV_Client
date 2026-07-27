#!/usr/bin/env node
/**
 * Clean build artifacts (Android-style "clean").
 *
 *   npm run clean           — dist, Rust target, Vite caches, gen (~5 GB here)
 *   npm run clean:all       — same + node_modules (max space for a project pause)
 *
 * Resume later:
 *   npm install
 *   npm run build:desktop-deps   # required: packages point at ./dist (not in git)
 *   npm run build:desktop        # or: npm run tauri:dev -w @webdav-client/desktop
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const deep = process.argv.includes('--deep') || process.argv.includes('--all');

const DIR_NAMES = new Set([
  'dist',
  'target',
  '.vite',
  '.turbo',
  '.cache',
  'coverage',
  '.nyc_output',
  'playwright-report',
  'test-results',
]);

const EXTRA_PATHS = [
  'apps/desktop/src-tauri/gen',
  'apps/desktop/src-tauri/WixTools',
];

function walkCollect(dir, out, depth = 0) {
  if (depth > 8) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const name = ent.name;
    const full = path.join(dir, name);
    if (name === 'node_modules' && !deep) continue;
    if (name === '.git' || name === '.cursor') continue;
    if (DIR_NAMES.has(name) || (deep && name === 'node_modules')) {
      out.push(full);
      continue;
    }
    walkCollect(full, out, depth + 1);
  }
}

function rm(p) {
  if (!fs.existsSync(p)) return { path: p, ok: false, bytes: 0 };
  let bytes = 0;
  try {
    bytes = du(p);
  } catch {
    /* ignore */
  }
  fs.rmSync(p, { recursive: true, force: true });
  return { path: p, ok: true, bytes };
}

function du(p) {
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink()) return 0;
  if (!st.isDirectory()) return st.size;
  let total = 0;
  for (const name of fs.readdirSync(p)) {
    total += du(path.join(p, name));
  }
  return total;
}

function fmt(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MiB`;
  return `${(n / 1024 ** 3).toFixed(2)} GiB`;
}

const victims = [];
walkCollect(root, victims);
for (const rel of EXTRA_PATHS) {
  const full = path.join(root, rel);
  if (fs.existsSync(full) && !victims.includes(full)) victims.push(full);
}

// *.tsbuildinfo
function walkTsbuild(dir, out, depth = 0) {
  if (depth > 8) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'target') continue;
      walkTsbuild(full, out, depth + 1);
    } else if (ent.name.endsWith('.tsbuildinfo')) {
      out.push(full);
    }
  }
}
walkTsbuild(root, victims);

victims.sort((a, b) => a.localeCompare(b));

console.log(deep ? '=== clean:all (incl. node_modules) ===' : '=== clean (build artifacts) ===');
let freed = 0;
let count = 0;
for (const p of victims) {
  const r = rm(p);
  if (!r.ok) continue;
  count++;
  freed += r.bytes;
  console.log(`  − ${path.relative(root, p)} (${fmt(r.bytes)})`);
}

console.log(`Removed ${count} path(s), freed ~${fmt(freed)}`);
if (!deep) {
  console.log('\nTip: npm run clean:all  — also delete node_modules (max space for a pause)');
}
console.log(`
Resume later:
  npm install
  npm run build              # packages + web + cli
  npm run build:desktop      # Tauri release (or: npm run tauri:dev -w @webdav-client/desktop)
`);
