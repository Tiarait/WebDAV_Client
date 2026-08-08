import type { DavListing } from '@webdav-client/core';

/** Soft cap — enough for Back/Forward without unbounded memory. */
const MAX_ENTRIES = 32;

interface CacheEntry {
  listing: DavListing;
  at: number;
}

const store = new Map<string, CacheEntry>();

function normalizePath(path: string): string {
  let p = path.trim() || '/';
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/{2,}/g, '/');
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p || '/';
}

export function listingCacheKey(baseUrl: string, path: string): string {
  const base = (baseUrl || '').replace(/\/+$/, '');
  return `${base}\0${normalizePath(path || '/')}`;
}

export function getCachedListing(baseUrl: string, path: string): DavListing | null {
  const hit = store.get(listingCacheKey(baseUrl, path));
  return hit?.listing ?? null;
}

export function setCachedListing(baseUrl: string, listing: DavListing): void {
  const key = listingCacheKey(baseUrl, listing.path);
  if (store.has(key)) store.delete(key);
  store.set(key, { listing, at: Date.now() });
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest == null) break;
    store.delete(oldest);
  }
}

/** Drop cached listings for one server (or everything). Call after mutations. */
export function invalidateListingCache(baseUrl?: string | null): void {
  if (!baseUrl) {
    store.clear();
    return;
  }
  const prefix = `${baseUrl.replace(/\/+$/, '')}\0`;
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}
