import type { DavClient, DavListing } from '@webdav-client/core';
import { DavError } from '@webdav-client/core';
import { canServerSyncCollection } from './serverSyncState.js';

/**
 * Refresh a folder listing: try RFC 6578 sync when we have a cached token,
 * otherwise fall back to PROPFIND depth 1.
 */
export async function fetchListing(
  client: DavClient,
  path: string,
  opts: {
    signal: AbortSignal;
    cached: DavListing | null;
    force?: boolean;
  },
): Promise<DavListing> {
  const token = !opts.force ? opts.cached?.syncToken : null;
  if (
    opts.cached &&
    token &&
    canServerSyncCollection(client.baseUrl) &&
    !opts.force
  ) {
    try {
      const delta = await client.syncCollection(path, token, opts.signal);
      return client.mergeListingDelta(opts.cached, delta);
    } catch (e) {
      if (e instanceof DavError && (e.status === 403 || e.status === 405)) {
        // Stale/unknown token — full listing below.
      } else {
        throw e;
      }
    }
  }

  return client.list(path, 1, opts.signal);
}
