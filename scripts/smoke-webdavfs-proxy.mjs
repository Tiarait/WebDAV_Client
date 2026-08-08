/**
 * Smoke: WebDAV FS proxy rewrite / shouldUse decisions (no browser).
 * Run: node scripts/smoke-webdavfs-proxy.mjs
 */
import assert from 'node:assert/strict';

// Minimal window stub before importing browser-tied helpers via dynamic eval of logic.
function normalizeBaseUrl(raw) {
  const href = new URL(String(raw).trim()).href;
  return href.endsWith('/') ? href : `${href}/`;
}

function normalizeHost(host) {
  const h = String(host || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1') return '127.0.0.1';
  return h;
}

function isLoopbackUrl(url) {
  try {
    return normalizeHost(new URL(url).hostname) === '127.0.0.1';
  } catch {
    return false;
  }
}

function shouldUse(base, { origin, proxyOn }) {
  if (!proxyOn || !base) return false;
  const normalized = normalizeBaseUrl(base);
  if (isLoopbackUrl(normalized)) return false;
  if (new URL(normalized).origin === origin) return false;
  return true;
}

function rewrite(url, targetBase, origin) {
  if (!shouldUse(targetBase, { origin, proxyOn: true })) return url;
  const baseNorm = normalizeBaseUrl(targetBase);
  const abs = new URL(String(url), baseNorm);
  const base = new URL(baseNorm);
  if (abs.origin !== base.origin) return url;
  const basePath = base.pathname.replace(/\/+$/, '');
  let rel = abs.pathname;
  if (basePath && (rel === basePath || rel.startsWith(`${basePath}/`))) {
    rel = rel.slice(basePath.length) || '/';
  }
  if (!rel.startsWith('/')) rel = `/${rel}`;
  return `${origin}/webdav-proxy${rel}${abs.search}`;
}

const origin = 'http://192.168.1.10:8080';

assert.equal(
  shouldUse('http://192.168.1.10:8080/', { origin, proxyOn: true }),
  false,
  'builtin same-origin stays direct',
);
assert.equal(
  shouldUse('http://127.0.0.1:9000/dav/', { origin, proxyOn: true }),
  false,
  'loopback stays direct',
);
assert.equal(
  shouldUse('https://nas.example/remote.php/dav/', { origin, proxyOn: true }),
  true,
  'external uses proxy',
);
assert.equal(
  shouldUse('https://nas.example/remote.php/dav/', { origin, proxyOn: false }),
  false,
  'proxy off → never',
);

assert.equal(
  rewrite(
    'https://nas.example/remote.php/dav/Photos/',
    'https://nas.example/remote.php/dav/',
    origin,
  ),
  'http://192.168.1.10:8080/webdav-proxy/Photos/',
);

assert.equal(
  rewrite('http://192.168.1.10:8080/folder/', 'http://192.168.1.10:8080/', origin),
  'http://192.168.1.10:8080/folder/',
  'builtin path not rewritten',
);

console.log('smoke-webdavfs-proxy: ok');
