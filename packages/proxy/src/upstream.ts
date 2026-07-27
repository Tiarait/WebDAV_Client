import { DAV_PROXY_PREFIX } from '@webdav-client/platform-api';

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

  if (rel === '/' || rel === '') {
    const u = new URL(normalizedBase);
    if (search) u.search = search;
    return u.href;
  }

  const u = new URL(rel.replace(/^\/+/, ''), normalizedBase);
  if (search) u.search = search;
  return u.href;
}
