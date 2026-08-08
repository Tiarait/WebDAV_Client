/**
 * Per-server session cache: does this DAV host advertise `x-thumb`?
 * Keyed by normalized base URL so listing thumbs work without a serverId prop.
 */
import { ref } from 'vue';
import type { DavClient } from '@webdav-client/core';
import { detectServerImageThumbs } from './serverThumbs.js';

function normBase(url: string): string {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
}

const byBase = ref<Map<string, boolean>>(new Map());
/** Coalesce concurrent OPTIONS probes per host. */
const inflight = new Map<string, Promise<boolean>>();

export function setServerImageThumbs(baseUrl: string, enabled: boolean) {
  const key = normBase(baseUrl);
  if (!key) return;
  const next = new Map(byBase.value);
  next.set(key, enabled);
  byBase.value = next;
}

export function canServerImageThumbs(baseUrl: string | null | undefined): boolean {
  if (!baseUrl) return false;
  return byBase.value.get(normBase(baseUrl)) === true;
}

/** True once OPTIONS (or ensure) has finished for this base — success or fail. */
export function hasServerImageThumbsProbe(baseUrl: string | null | undefined): boolean {
  if (!baseUrl) return false;
  return byBase.value.has(normBase(baseUrl));
}

export function clearServerImageThumbs() {
  byBase.value = new Map();
  inflight.clear();
}

export async function refreshServerImageThumbsCapability(opts: {
  client: DavClient;
}): Promise<boolean> {
  const key = normBase(opts.client.baseUrl);
  if (!key) return false;
  const existing = inflight.get(key);
  if (existing) return existing;

  const job = (async () => {
    try {
      const enabled = await detectServerImageThumbs(opts.client);
      setServerImageThumbs(opts.client.baseUrl, enabled);
      return enabled;
    } catch {
      setServerImageThumbs(opts.client.baseUrl, false);
      return false;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}

/**
 * Wait for the host's x-thumb probe (start one if needed).
 * Listing thumbs must call this before choosing server vs client capture —
 * otherwise early tiles race OPTIONS and fall back to Range/full GET.
 */
export async function ensureServerImageThumbsCapability(
  client: DavClient,
): Promise<boolean> {
  const key = normBase(client.baseUrl);
  if (!key) return false;
  if (byBase.value.has(key)) return byBase.value.get(key)!;
  return refreshServerImageThumbsCapability({ client });
}
