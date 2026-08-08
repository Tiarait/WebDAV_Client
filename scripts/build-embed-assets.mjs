#!/usr/bin/env node
/**
 * Build Vue embed SPA and optionally copy into a host assets directory.
 *
 * Usage (from repo root):
 *   node scripts/build-embed-assets.mjs
 *       → apps/web/dist-embed/
 *
 *   node scripts/build-embed-assets.mjs copy <assets-dir>
 *   node scripts/build-embed-assets.mjs copy --to <assets-dir>
 *       → copies dist into that exact folder (builds first if missing)
 *
 * Destination is the assets folder itself (no Android-layout guessing), e.g.:
 *   …/WebDavFS/app/src/main/assets/client_vue
 *
 * Env (optional): EMBED_ASSETS_DIR
 *
 * npm:
 *   npm run build:embed-assets
 *   npm run copy:embed-assets -- /abs/path/to/…/assets/client_vue
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB_APP = path.join(ROOT, 'apps/web');
const DIST = path.join(WEB_APP, 'dist');
const OUT = path.join(WEB_APP, 'dist-embed');
/** Default host embed profile (same-origin `/`, uiBase `/~assets~/`). */
const EMBED_CONFIG = path.join(WEB_APP, 'embed.webdavfs.json');

const argv = process.argv.slice(2);
const isCopy = argv[0] === 'copy' || argv.includes('--copy');

function run(cmd, args, env = {}) {
  const r = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) process.exit(r.status || 1);
}

function injectConfigJs(html) {
  if (/<script\b[^>]*\bsrc=["']\/config-js["']/.test(html)) return html;
  const tag =
    '<script type="text/javascript" src="/config-js"></script>\n' +
    '    <script>(function(){try{var n=typeof appName==="string"&&appName||window.appName;if(n)document.title=n;}catch(e){}})();</script>';
  const moduleOpen = html.match(/^([ \t]*)(<script\b[^>]*\btype=["']module["'][^>]*>)/m);
  if (moduleOpen) {
    const indent = moduleOpen[1] ?? '';
    return html.replace(moduleOpen[0], `${indent}${tag}\n${moduleOpen[0]}`);
  }
  if (html.includes('</head>')) {
    return html.replace('</head>', `    ${tag}\n  </head>`);
  }
  return `${tag}\n${html}`;
}

function rmrf(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const from = path.join(src, name);
    const to = path.join(dest, name);
    const st = fs.statSync(from);
    if (st.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

/**
 * Destination must be the assets directory itself (e.g. …/client_vue).
 * Refuse common mistakes: Android project root, or the parent `assets/` folder
 * that also holds `client/`, `client_old/`, store icons, etc.
 */
function resolveAssetsTarget(raw) {
  const input = path.resolve(raw);

  // Mistake: host project root (has app/src/main/assets underneath).
  const androidAssets = path.join(input, 'app/src/main/assets');
  if (fs.existsSync(androidAssets)) {
    console.error('Pass the embed assets folder, not the host project root:');
    console.error('');
    console.error(`  npm run copy:embed-assets -- ${path.join(androidAssets, 'client_vue')}`);
    console.error('');
    return null;
  }

  // Mistake: Android `assets/` root (would wipe client/, announcements, …).
  if (path.basename(input) === 'assets') {
    const siblingClient = path.join(input, 'client');
    const siblingVue = path.join(input, 'client_vue');
    if (fs.existsSync(siblingClient) || fs.existsSync(siblingVue) || fs.existsSync(path.join(input, 'client_old'))) {
      console.error('Refusing to copy into the Android assets/ root (would wipe other UI slots).');
      console.error('Use the Vue slot folder:');
      console.error('');
      console.error(`  npm run copy:embed-assets -- ${siblingVue}`);
      console.error('');
      return null;
    }
    // Empty / unknown assets dir named "assets" — still warn if it already has mixed content.
    const names = fs.existsSync(input) ? fs.readdirSync(input) : [];
    const dangerous = names.some((n) =>
      ['client', 'client_old', 'client_vue', 'announcements.json'].includes(n),
    );
    if (dangerous) {
      console.error('Refusing to copy into a shared assets/ directory.');
      console.error(`  npm run copy:embed-assets -- ${path.join(input, 'client_vue')}`);
      return null;
    }
  }

  // After a bad copy, assets/ may already contain only embed files — detect by layout.
  if (
    fs.existsSync(path.join(input, 'index.html')) &&
    fs.existsSync(path.join(input, 'assets')) &&
    path.basename(input) === 'assets'
  ) {
    console.error('This looks like the Android assets/ root, not client_vue/.');
    console.error(`  npm run copy:embed-assets -- ${path.join(input, 'client_vue')}`);
    return null;
  }

  const parent = path.dirname(input);
  if (!fs.existsSync(parent)) {
    console.error(`Parent directory not found: ${parent}`);
    return null;
  }
  return input;
}

function parseCopyDest() {
  const toIdx = argv.indexOf('--to');
  if (toIdx >= 0 && argv[toIdx + 1]) {
    return argv[toIdx + 1];
  }
  if (process.env.EMBED_ASSETS_DIR) {
    return process.env.EMBED_ASSETS_DIR;
  }
  if (argv[0] === 'copy' && argv[1] && !argv[1].startsWith('-')) {
    return argv[1];
  }
  const copyFlag = argv.indexOf('--copy');
  if (copyFlag >= 0 && argv[copyFlag + 1] && !argv[copyFlag + 1].startsWith('-')) {
    return argv[copyFlag + 1];
  }
  return null;
}

function usageCopy() {
  console.error('Copy destination required — full path to the assets folder.');
  console.error('');
  console.error(
    '  npm run copy:embed-assets -- /path/to/WebDavFS/app/src/main/assets/client_vue',
  );
  console.error('  npm run copy:embed-assets -- --to /abs/path/to/assets/dir');
  console.error('  EMBED_ASSETS_DIR=/abs/path/to/assets/dir npm run copy:embed-assets');
}

function build() {
  console.log('Building packages + embed assets profile…');
  run('npm', ['run', 'build', '-w', '@webdav-client/core']);
  run('npm', ['run', 'build', '-w', '@webdav-client/platform-api']);
  run('npm', ['run', 'build', '-w', '@webdav-client/proxy']);
  run('npm', ['run', 'build', '-w', '@webdav-client/platform-web']);
  run('npm', ['run', 'build', '-w', '@webdav-client/ui']);
  run('npm', ['run', 'build:embed', '-w', '@webdav-client/web'], {
    WD_EMBED: '1',
    WD_EMBED_CONFIG: EMBED_CONFIG,
  });

  if (!fs.existsSync(DIST)) {
    console.error('Missing apps/web/dist after build');
    process.exit(1);
  }

  rmrf(OUT);
  copyDir(DIST, OUT);

  const indexPath = path.join(OUT, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  html = injectConfigJs(html);
  html = html.replace(/href="\/~assets~\/favicon\.ico"/g, 'href="/favicon.ico"');
  fs.writeFileSync(indexPath, html, 'utf8');

  const marker = {
    builtAt: new Date().toISOString(),
    source: 'WebDAV_client',
    version: JSON.parse(
      fs.readFileSync(path.join(WEB_APP, 'package.json'), 'utf8'),
    ).version,
    embedConfig: path.basename(EMBED_CONFIG),
    uiBase: '/~assets~/',
    notes:
      'Install with: npm run copy:embed-assets -- /abs/path/to/…/assets/client_vue',
  };
  fs.writeFileSync(path.join(OUT, 'EMBED_META.json'), `${JSON.stringify(marker, null, 2)}\n`);

  console.log(`Prepared: ${OUT}`);
}

function installTo(destRaw) {
  if (!destRaw) {
    usageCopy();
    process.exit(1);
  }

  const assetsTarget = resolveAssetsTarget(destRaw);
  if (!assetsTarget) {
    process.exit(1);
  }

  if (!fs.existsSync(OUT)) {
    console.log('dist-embed missing — building first…');
    build();
  }

  fs.mkdirSync(assetsTarget, { recursive: true });
  for (const name of fs.readdirSync(assetsTarget)) {
    if (name === 'README.md') continue;
    rmrf(path.join(assetsTarget, name));
  }
  for (const name of fs.readdirSync(OUT)) {
    const from = path.join(OUT, name);
    const to = path.join(assetsTarget, name);
    const st = fs.statSync(from);
    if (st.isDirectory()) {
      rmrf(to);
      copyDir(from, to);
    } else {
      fs.copyFileSync(from, to);
    }
  }
  console.log(`Copied → ${assetsTarget}`);
}

if (isCopy) {
  if (argv[0] !== 'copy' && argv.includes('--copy') && argv.includes('--build')) {
    build();
  }
  installTo(parseCopyDest());
} else {
  build();
  console.log('');
  console.log('Next (explicit assets path):');
  console.log(
    '  npm run copy:embed-assets -- /path/to/WebDavFS/app/src/main/assets/client_vue',
  );
}
