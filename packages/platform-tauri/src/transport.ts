import type { DavTransport } from '@webdav-client/core';

/**
 * Native HTTP via Tauri plugin — no browser CORS for remote DAV.
 */
export async function createTauriTransport(): Promise<DavTransport> {
  const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
  return (input, init) => tauriFetch(input, init);
}
