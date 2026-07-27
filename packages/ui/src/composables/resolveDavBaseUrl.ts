import { normalizeBaseUrl } from '@webdav-client/core';

/** Resolve absolute or same-origin-relative DAV base (`/`, `/dav/`, full URL). */
export function resolveDavBaseUrl(raw: string, origin = typeof window !== 'undefined' ? window.location.origin : ''): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    return normalizeBaseUrl(trimmed);
  } catch {
    if (!origin) return normalizeBaseUrl(new URL(trimmed, 'http://localhost').href);
    return normalizeBaseUrl(new URL(trimmed, origin).href);
  }
}
