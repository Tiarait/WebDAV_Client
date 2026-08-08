import type { DavClient } from '@webdav-client/core';
import { parseDavTokens } from './folderArchive.js';

export const SERVER_SYNC_DAV_TOKEN = 'sync-collection';

export function davAdvertisesSyncCollection(tokens: string[]): boolean {
  return tokens.includes(SERVER_SYNC_DAV_TOKEN);
}

/** OPTIONS fingerprint — Dav advertises sync-collection and Allow has REPORT. */
export async function detectServerSyncCollection(client: DavClient): Promise<boolean> {
  try {
    const res = await client.options('/');
    const davHdr = res.headers.get('DAV') || res.headers.get('Dav');
    if (!davAdvertisesSyncCollection(parseDavTokens(davHdr))) return false;
    const allow = res.headers.get('Allow') || res.headers.get('allow') || '';
    const methods = allow
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    return methods.includes('REPORT');
  } catch {
    return false;
  }
}
