import { DAV_PROXY_PREFIX } from '@webdav-client/platform-api';

/** Query param for `<img>` / media tags that cannot send X-WebDAV-Target-Base. */
export const TARGET_BASE_QUERY = 'wd_target_base';

/** Build upstream WebDAV URL from proxy request path + target base header. */
export function buildUpstreamUrl(reqUrl: string, baseHeader: string): string {
  const base = String(baseHeader || '').trim();
  if (!/^https?:\/\//i.test(base)) {
    throw new Error('Invalid X-WebDAV-Target-Base');
  }
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const [pathname, search = ''] = (reqUrl || '/').split('?');
  const rel = pathname.startsWith(DAV_PROXY_PREFIX)
    ? pathname.slice(DAV_PROXY_PREFIX.length) || '/'
    : '/';
  if (rel.includes('..')) throw new Error('Invalid proxy path');

  // Drop routing-only query keys before hitting the upstream DAV host.
  let forwardSearch = '';
  if (search) {
    const params = new URLSearchParams(
      search.startsWith('?') ? search.slice(1) : search,
    );
    params.delete(TARGET_BASE_QUERY);
    const q = params.toString();
    forwardSearch = q;
  }

  if (rel === '/' || rel === '') {
    const u = new URL(normalizedBase);
    if (forwardSearch) u.search = forwardSearch;
    return u.href;
  }

  const u = new URL(rel.replace(/^\/+/, ''), normalizedBase);
  if (forwardSearch) u.search = forwardSearch;
  return u.href;
}

/** Resolve target base from header or `wd_target_base` query (media-element safe). */
export function resolveProxyTargetBase(
  reqUrl: string,
  headerValue: string | string[] | undefined,
): string | null {
  if (typeof headerValue === 'string' && headerValue.trim()) {
    return headerValue.trim();
  }
  if (Array.isArray(headerValue) && headerValue[0]?.trim()) {
    return headerValue[0].trim();
  }
  try {
    const q = (reqUrl || '').split('?')[1] || '';
    const fromQuery = new URLSearchParams(q).get(TARGET_BASE_QUERY);
    return fromQuery?.trim() || null;
  } catch {
    return null;
  }
}
