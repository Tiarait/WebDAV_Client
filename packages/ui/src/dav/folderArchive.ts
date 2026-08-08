/**
 * Server-side “download folder as ZIP” — not part of WebDAV RFC.
 * Adapters map known products to the GET shape they document.
 */
import type { DavClient } from '@webdav-client/core';

/** How the client should request a folder archive. */
export type FolderArchiveAdapter = 'dufs' | 'nextcloud';

/**
 * Manual / detected product class for a saved server.
 * `auto` = fingerprint on connect; `generic` = no folder-ZIP.
 */
export type ServerKind = 'auto' | 'generic' | 'dufs' | 'nextcloud';

export const SERVER_KINDS: ServerKind[] = [
  'auto',
  'dufs',
  'nextcloud',
  'generic',
];

export function isServerKind(v: unknown): v is ServerKind {
  return typeof v === 'string' && (SERVER_KINDS as string[]).includes(v);
}

export function isFolderArchiveAdapter(v: unknown): v is FolderArchiveAdapter {
  return v === 'dufs' || v === 'nextcloud';
}

/** Resolve adapter from a stored preference (non-auto). */
export function adapterFromKind(kind: ServerKind): FolderArchiveAdapter | null {
  if (kind === 'dufs' || kind === 'nextcloud') return kind;
  return null;
}

export function parseDavTokens(davHeader: string | null | undefined): string[] {
  if (!davHeader) return [];
  return davHeader
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Custom capability token (rare; honor when present). */
export function davAdvertisesArchiveZip(tokens: string[]): boolean {
  return tokens.includes('x-archive-zip');
}

export function guessAdapterFromServerHeader(
  server: string | null | undefined,
): FolderArchiveAdapter | null {
  const s = (server || '').toLowerCase();
  if (!s) return null;
  if (/\bdufs\b/.test(s)) return 'dufs';
  if (/\bnextcloud\b/.test(s) || /\bowncloud\b/.test(s)) return 'nextcloud';
  return null;
}

export function guessAdapterFromUrl(baseUrl: string): FolderArchiveAdapter | null {
  const u = (baseUrl || '').toLowerCase();
  if (!u) return null;
  if (u.includes('/remote.php/dav') || u.includes('/remote.php/webdav')) {
    return 'nextcloud';
  }
  return null;
}

/**
 * Build a streaming GET target for folder → ZIP.
 * Same shape as file download (`url` + auth headers) — browser/desktop stream to disk.
 */
export function prepareFolderArchiveGet(
  client: DavClient,
  folderPath: string,
  adapter: FolderArchiveAdapter,
): { url: string; headers: Record<string, string>; downloadName: string } {
  // Collections need a trailing slash on many servers (NC/Sabre, some dufs setups).
  const collPath =
    !folderPath || folderPath === '/'
      ? '/'
      : folderPath.endsWith('/')
        ? folderPath
        : `${folderPath}/`;
  const prepared = client.prepareGet(collPath);
  const headers = { ...prepared.headers };
  const baseName =
    folderPath.replace(/\/+$/, '').split('/').filter(Boolean).pop() || 'folder';
  const downloadName = `${baseName}.zip`;

  const u = new URL(prepared.url);
  if (adapter === 'dufs') {
    // dufs: GET /dir?zip (empty value is fine; key presence matters)
    u.searchParams.set('zip', '');
  } else {
    // Nextcloud / ownCloud: Accept: application/zip on collection GET
    headers.Accept = 'application/zip';
    // Query fallback when some proxies strip Accept on downloads
    if (!u.searchParams.has('accept')) {
      u.searchParams.set('accept', 'zip');
    }
  }

  return { url: u.toString(), headers, downloadName };
}

export interface FolderArchiveDetectResult {
  adapter: FolderArchiveAdapter | null;
  /** Effective kind to persist (never `auto`). */
  kind: Exclude<ServerKind, 'auto'>;
  source: 'pref' | 'server-header' | 'url' | 'dav-token' | 'none';
}

/**
 * Fingerprint folder-ZIP support. Does not download a body.
 * Pref wins; otherwise Server / URL / DAV tokens from OPTIONS.
 */
export async function detectFolderArchive(
  client: DavClient,
  opts: { kindPref?: ServerKind; baseUrl?: string } = {},
): Promise<FolderArchiveDetectResult> {
  const pref = opts.kindPref ?? 'auto';
  if (pref === 'generic') {
    return { adapter: null, kind: 'generic', source: 'pref' };
  }
  if (pref === 'dufs' || pref === 'nextcloud') {
    return { adapter: pref, kind: pref, source: 'pref' };
  }

  let serverHdr: string | null = null;
  let davHdr: string | null = null;
  try {
    const res = await client.options('/');
    serverHdr = res.headers.get('Server') || res.headers.get('server');
    davHdr = res.headers.get('DAV') || res.headers.get('Dav');
  } catch {
    /* OPTIONS often blocked — fall through to URL heuristics */
  }

  const fromServer = guessAdapterFromServerHeader(serverHdr);
  if (fromServer) {
    return { adapter: fromServer, kind: fromServer, source: 'server-header' };
  }

  const base = opts.baseUrl || client.baseUrl;
  const fromUrl = guessAdapterFromUrl(base);
  if (fromUrl) {
    return { adapter: fromUrl, kind: fromUrl, source: 'url' };
  }

  const tokens = parseDavTokens(davHdr);
  if (davAdvertisesArchiveZip(tokens)) {
    // Token says “zip exists”; request shape defaults to Nextcloud Accept.
    return { adapter: 'nextcloud', kind: 'nextcloud', source: 'dav-token' };
  }

  return { adapter: null, kind: 'generic', source: 'none' };
}
