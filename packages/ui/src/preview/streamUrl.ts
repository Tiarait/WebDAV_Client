/**
 * Decide whether a prepared DAV GET can be used as `<img>` / `<video>` / `<audio>` src.
 * Media elements cannot attach custom headers — only cookies / browser Basic cache /
 * credentials embedded in the URL userinfo (`http://user:pass@host/…`).
 */

const TARGET_BASE_QUERY = 'wd_target_base';

function isApiDavProxyUrl(url: string): boolean {
  return /\/api\/dav(\/|\?|$)/i.test(url);
}

function isWebDavFsProxyUrl(url: string): boolean {
  return /\/webdav-proxy(\/|\?|$)/i.test(url);
}

function hasTargetBaseQuery(url: string): boolean {
  try {
    const u = new URL(
      url,
      typeof location !== 'undefined' ? location.href : 'http://localhost',
    );
    return !!u.searchParams.get(TARGET_BASE_QUERY);
  } catch {
    return false;
  }
}

export function canUseMediaElementUrl(remote: {
  url: string;
  headers: Record<string, string>;
}): boolean {
  const headers = remote.headers || {};
  const auth = headers.Authorization || headers.authorization;
  const targetBase =
    headers['X-WebDAV-Target-Base'] || headers['x-webdav-target-base'];

  // Cookie / query-routed same-origin proxies — media tags cannot send custom headers.
  if (isWebDavFsProxyUrl(remote.url)) return true;
  if (isApiDavProxyUrl(remote.url)) {
    // Bare `/api/dav` without routing info → 400 Missing X-WebDAV-Target-Base.
    return !!(targetBase || hasTargetBaseQuery(remote.url));
  }

  // Header-routed CLI/BFF proxy on a non-proxy URL — cannot attach Target-Base.
  if (targetBase) return false;

  // Explicit Authorization cannot be attached by <img>/<video>/<audio>.
  if (auth) return false;

  // Same-origin without custom headers: cookies / optional browser Basic cache.
  try {
    if (typeof location !== 'undefined' && location.origin) {
      const u = new URL(remote.url, location.href);
      if (u.origin === location.origin) return true;
    }
  } catch {
    /* ignore */
  }

  // Cross-origin public URL (no auth headers) — or userinfo already in the URL.
  return true;
}

/**
 * Finalize a URL for `<video>` / `<audio>` / `<img>`:
 * embed X-WebDAV-Target-Base as a query param so same-origin proxies can route
 * without relying on headers (media elements cannot send them).
 */
export function mediaElementUrl(remote: {
  url: string;
  headers: Record<string, string>;
}): string {
  const headers = remote.headers || {};
  const targetBase =
    headers['X-WebDAV-Target-Base'] || headers['x-webdav-target-base'];
  const needsQuery =
    !!targetBase &&
    (isWebDavFsProxyUrl(remote.url) || isApiDavProxyUrl(remote.url));
  if (!needsQuery || !targetBase) {
    return remote.url;
  }
  try {
    const u = new URL(
      remote.url,
      typeof location !== 'undefined' ? location.href : undefined,
    );
    if (!u.searchParams.has(TARGET_BASE_QUERY)) {
      u.searchParams.set(TARGET_BASE_QUERY, targetBase);
    }
    return u.href;
  } catch {
    return remote.url;
  }
}

export function hasDavAuthHeader(headers: Record<string, string>): boolean {
  return !!(headers.Authorization || headers.authorization);
}

function stripAuthHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  const next = { ...headers };
  delete next.Authorization;
  delete next.authorization;
  return next;
}

/**
 * Embed Basic credentials into the URL userinfo so `<video>` / `<audio>` can
 * Range-stream without a same-origin cookie proxy (and without downloading a blob).
 *
 * Only for direct http(s) upstreams — never for `/webdav-proxy/` (cookies) or
 * header-routed `/api/dav`.
 */
export function withBasicAuthInUrl(
  url: string,
  headers: Record<string, string>,
): { url: string; headers: Record<string, string> } | null {
  const auth = headers.Authorization || headers.authorization;
  if (!auth) return null;
  const m = /^Basic\s+(\S+)/i.exec(auth.trim());
  if (!m?.[1]) return null;

  let user = '';
  let pass = '';
  try {
    const decoded = atob(m[1]);
    const i = decoded.indexOf(':');
    if (i < 0) return null;
    user = decoded.slice(0, i);
    pass = decoded.slice(i + 1);
  } catch {
    return null;
  }

  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (/\/webdav-proxy(\/|\?|$)/i.test(u.pathname)) return null;
    // Already credentialed (or opaque) — just drop the header for media tags.
    if (u.username || u.password) {
      return { url: u.href, headers: stripAuthHeaders(headers) };
    }
    // URL.username/password setters encode correctly (including `@` / `:` in pass).
    u.username = user;
    u.password = pass;
    return { url: u.href, headers: stripAuthHeaders(headers) };
  } catch {
    return null;
  }
}

/**
 * URL for `<video>` / `<audio>` / `<img>`.
 *
 * - No Authorization → use the upstream URL directly. Media elements do not need
 *   CORS for playback, so `/webdav-proxy/` would only add latency via the phone.
 * - With Authorization → prefer adapted cookie-proxy URL; else Basic userinfo URL
 *   so progressive Range playback works without a full blob download.
 */
export function resolveMediaElementUrl(
  prepared: { url: string; headers: Record<string, string> },
  adapted: { url: string; headers: Record<string, string> },
): string | null {
  if (!hasDavAuthHeader(prepared.headers)) {
    return canUseMediaElementUrl(prepared) ? mediaElementUrl(prepared) : null;
  }
  if (canUseMediaElementUrl(adapted)) {
    return mediaElementUrl(adapted);
  }
  // Prefer embedding into the adapted URL when it is still the upstream host
  // (davProxyKind: none). Cookie/header proxies are handled above / rejected.
  const embedded =
    withBasicAuthInUrl(adapted.url, prepared.headers) ||
    withBasicAuthInUrl(prepared.url, prepared.headers);
  if (embedded && canUseMediaElementUrl(embedded)) {
    return mediaElementUrl(embedded);
  }
  return null;
}

/**
 * Media-safe URL **without** embedding Basic credentials (listing thumbs, etc.).
 * Cookie `/webdav-proxy/`, same-origin, or public — otherwise null → authenticated GET.
 */
export function resolveMediaSafeUrlNoBasic(
  prepared: { url: string; headers: Record<string, string> },
  adapted: { url: string; headers: Record<string, string> },
): string | null {
  const candidate = canUseMediaElementUrl(adapted)
    ? adapted
    : canUseMediaElementUrl(prepared)
      ? prepared
      : null;
  return candidate ? mediaElementUrl(candidate) : null;
}
