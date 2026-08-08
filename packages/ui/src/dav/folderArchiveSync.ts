/**
 * Persist + session-cache sync for per-server folder→ZIP capability.
 */
import type { DavClient } from '@webdav-client/core';
import {
  adapterFromKind,
  detectFolderArchive,
  type FolderArchiveAdapter,
  type ServerKind,
} from './folderArchive.js';
import { setFolderArchiveAdapter } from './folderArchiveState.js';

export function hydrateFolderArchiveFromRecord(rec: {
  id: string;
  kind?: ServerKind;
  folderArchive?: FolderArchiveAdapter | null;
}) {
  if (rec.folderArchive !== undefined) {
    setFolderArchiveAdapter(rec.id, rec.folderArchive);
    return;
  }
  // Manual kind without a prior probe still enables the matching adapter.
  setFolderArchiveAdapter(rec.id, adapterFromKind(rec.kind ?? 'auto'));
}

export async function refreshFolderArchiveCapability(
  opts: {
    serverId: string;
    client: DavClient;
    kindPref?: ServerKind;
    /** Persist `folderArchive` on the server record. */
    persist?: (adapter: FolderArchiveAdapter | null) => void;
  },
): Promise<FolderArchiveAdapter | null> {
  const detected = await detectFolderArchive(opts.client, {
    kindPref: opts.kindPref ?? 'auto',
    baseUrl: opts.client.baseUrl,
  });
  opts.persist?.(detected.adapter);
  setFolderArchiveAdapter(opts.serverId, detected.adapter);
  return detected.adapter;
}
