import { gunzipSync } from 'fflate';
import type { DavClient, DavResource } from '@webdav-client/core';
import { formatBytes } from '@webdav-client/core';
import {
  summarizeArchive,
  type ArchiveSummary,
} from './archiveMeta.js';
import { createDavFetch } from './davFetch.js';
import { detectArchiveFormat } from './formatDetect.js';
import {
  ArchiveFetchError,
  fetchFullCapped,
  getMaxFullArchiveBytes,
} from './rangeFetch.js';
import { buildArchiveTree, type ArchiveTreeDir } from './tree.js';
import { listTarEntries } from './tarList.js';
import { listZipEntries } from './zipList.js';
import { openRemoteZip } from './zipRemote.js';
import { t } from '../i18n/index.js';

export interface ArchivePeekResult {
  tree: ArchiveTreeDir;
  summary: ArchiveSummary;
  /** Flat entry count (files + dirs reported by the archive). */
  entryCount: number;
  /** True when listing used HTTP Range (no full download). */
  ranged: boolean;
  close: () => Promise<void>;
}

export interface ArchivePeekRemote {
  url: string;
  headers: Record<string, string>;
}

/**
 * List archive contents for the preview sheet without entering browse mode.
 * Prefer ZIP Range listing; fall back to a capped full download for small archives.
 */
export async function peekArchiveTree(
  client: DavClient,
  file: DavResource,
  opts: { remote?: ArchivePeekRemote; signal?: AbortSignal } = {},
): Promise<ArchivePeekResult> {
  const detected = detectArchiveFormat(file.name);
  const kind = detected?.kind ?? 'zip';
  const ext = detected?.ext;
  const knownSize = file.size;
  const prepared = client.prepareGet(file.path);
  const remote = opts.remote ?? prepared;
  const davFetch = createDavFetch(client);

  if (kind === 'zip') {
    try {
      const session = await openRemoteZip(remote.url, remote.headers, {
        signal: opts.signal,
        fetch: davFetch,
      });
      const tree = buildArchiveTree(session.entries);
      const packedSize = session.size || knownSize;
      return {
        tree,
        summary: summarizeArchive(tree, session.entries, {
          kind,
          ext,
          packedSize,
        }),
        entryCount: session.entries.length,
        ranged: true,
        close: () => session.close(),
      };
    } catch (e) {
      if (knownSize != null && knownSize > getMaxFullArchiveBytes()) {
        throw e;
      }
      // Fall through to capped full download.
    }
  }

  if (kind === 'gzip' || kind === 'unsupported') {
    throw new ArchiveFetchError(
      'unsupported',
      t(
        'This archive format cannot be browsed in the app. Download the file to open it.',
      ),
    );
  }

  const bytes = await fetchFullCapped(
    remote.url,
    remote.headers,
    getMaxFullArchiveBytes(),
    knownSize,
    { signal: opts.signal, fetch: davFetch },
  );

  if (kind === 'tar' || kind === 'tar.gz') {
    const tarBytes = kind === 'tar.gz' ? gunzipSync(bytes) : bytes;
    if (tarBytes.byteLength > getMaxFullArchiveBytes()) {
      throw new ArchiveFetchError(
        'too_large',
        t(
          'Archive exceeds preview size limit (%s).',
          formatBytes(tarBytes.byteLength),
        ),
      );
    }
    const entries = listTarEntries(tarBytes);
    const tree = buildArchiveTree(entries);
    return {
      tree,
      summary: summarizeArchive(tree, entries, {
        kind,
        ext,
        packedSize: knownSize ?? bytes.byteLength,
      }),
      entryCount: entries.length,
      ranged: false,
      close: async () => {},
    };
  }

  const entries = listZipEntries(bytes);
  const tree = buildArchiveTree(entries);
  return {
    tree,
    summary: summarizeArchive(tree, entries, {
      kind,
      ext,
      packedSize: knownSize ?? bytes.byteLength,
    }),
    entryCount: entries.length,
    ranged: false,
    close: async () => {},
  };
}
