/**
 * OPTIONS-based capability probe — port of pred's `webdav-capabilities.js`.
 * Fails open: until proven otherwise (or when the probe fails), every method
 * is considered allowed, so a server that just doesn't answer OPTIONS well
 * doesn't lock the UI down.
 */
import { ref } from 'vue';
import type { DavClient } from '@webdav-client/core';

const allow = ref<Set<string> | null>(null);

/** Parse the `Allow` header from an OPTIONS response into an uppercase method set. */
export async function probeCapabilities(
  client: DavClient,
  path = '/',
): Promise<Set<string> | null> {
  try {
    const res = await client.request('OPTIONS', path);
    const header = res.headers.get('Allow') ?? res.headers.get('allow') ?? '';
    const methods = header
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    return methods.length ? new Set(methods) : null;
  } catch {
    return null;
  }
}

/** Re-probes capabilities for the current session; call on connect/disconnect. */
export async function refreshCapabilities(client: DavClient | null): Promise<void> {
  allow.value = client ? await probeCapabilities(client) : null;
}

/** True when `method` is allowed, or capabilities are unknown/unset (fail-open). */
export function canMethod(method: string): boolean {
  return !allow.value || allow.value.has(method.toUpperCase());
}

export function useDavCapabilities() {
  return { allow, canMethod, refreshCapabilities };
}
