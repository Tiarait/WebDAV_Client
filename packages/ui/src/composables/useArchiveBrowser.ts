import { gunzipSync } from 'fflate';
import { computed, ref, shallowRef } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { errorMessage } from '../format.js';
import { t } from '../i18n/index.js';
import { detectArchiveFormat } from '../archive/formatDetect.js';
import {
  buildArchiveTree,
  getNodeAt,
  listChildren,
  type ArchiveTreeDir,
  type ArchiveTreeFile,
} from '../archive/tree.js';
import { extractTarEntry, listTarEntries, type TarEntry } from '../archive/tarList.js';
import { extractZipEntry, listZipEntries } from '../archive/zipList.js';

/** Virtual `DavResource.path` prefix for items rendered from an open archive. */
export const ARCHIVE_PATH_PREFIX = '!archive/';

export function isArchiveVirtualPath(path: string): boolean {
  return path.startsWith(ARCHIVE_PATH_PREFIX);
}

function virtualPath(archivePath: string, inner: string): string {
  const encoded = encodeURIComponent(archivePath);
  return inner ? `${ARCHIVE_PATH_PREFIX}${encoded}/${inner}` : `${ARCHIVE_PATH_PREFIX}${encoded}`;
}

function dirResource(archivePath: string, dir: ArchiveTreeDir): DavResource {
  const path = virtualPath(archivePath, dir.path);
  return {
    href: path,
    path,
    name: dir.name,
    isDir: true,
    size: null,
    mime: null,
    etag: null,
    modified: null,
    created: null,
    permissions: null,
    childCount: dir.children.size + dir.files.length,
    quotaAvailable: null,
    quotaUsed: null,
  };
}

function fileResource(archivePath: string, file: ArchiveTreeFile): DavResource {
  const path = virtualPath(archivePath, file.path);
  return {
    href: path,
    path,
    name: file.name,
    isDir: false,
    size: file.size,
    mime: null,
    etag: null,
    modified: null,
    created: null,
    permissions: null,
    childCount: null,
    quotaAvailable: null,
    quotaUsed: null,
  };
}

/**
 * Read-only ZIP browsing overlaid on the current DAV listing. `dav.path`
 * intentionally stays put while an archive is open, since we're browsing
 * inside a file, not navigating the real tree — that also makes "exit
 * archive" trivial: it's just wherever `dav.path` already is.
 */
export function useArchiveBrowser() {
  const archiveFile = shallowRef<DavResource | null>(null);
  const buffer = shallowRef<Uint8Array | null>(null);
  const tree = shallowRef<ArchiveTreeDir | null>(null);
  const innerPath = ref('');
  const busy = ref(false);
  const error = ref<string | null>(null);
  /** Only set for tar/tar.gz archives — zip extraction goes through `unzipSync` by name instead. */
  const tarEntries = shallowRef<Map<string, TarEntry> | null>(null);

  const open = computed(() => archiveFile.value != null);

  const items = computed<DavResource[]>(() => {
    if (!tree.value || !archiveFile.value) return [];
    const { dirs, files } = listChildren(tree.value, innerPath.value);
    const archivePath = archiveFile.value.path;
    return [
      ...dirs.map((d) => dirResource(archivePath, d)),
      ...files.map((f) => fileResource(archivePath, f)),
    ];
  });

  /** `archive.zip/inner/path`, or just the archive name at its root. */
  const displayPath = computed(() => {
    if (!archiveFile.value) return '';
    return innerPath.value ? `${archiveFile.value.name}/${innerPath.value}` : archiveFile.value.name;
  });

  /** Virtual path of the parent folder, or `null` at archive root (caller falls back to dav.path). */
  const parentVirtualPath = computed(() => {
    if (!archiveFile.value || !innerPath.value) return null;
    const parts = innerPath.value.split('/').filter(Boolean);
    parts.pop();
    return virtualPath(archiveFile.value.path, parts.join('/'));
  });

  function innerFromVirtualPath(path: string): string | null {
    if (!archiveFile.value || !isArchiveVirtualPath(path)) return null;
    const encoded = encodeURIComponent(archiveFile.value.path);
    const root = `${ARCHIVE_PATH_PREFIX}${encoded}`;
    if (path === root) return '';
    const prefix = `${root}/`;
    return path.startsWith(prefix) ? path.slice(prefix.length) : null;
  }

  async function openFromDav(client: DavClient, file: DavResource) {
    busy.value = true;
    error.value = null;
    try {
      const res = await client.get(file.path);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const kind = detectArchiveFormat(file.name)?.kind;
      if (kind === 'tar' || kind === 'tar.gz') {
        const tarBytes = kind === 'tar.gz' ? gunzipSync(bytes) : bytes;
        const entries = listTarEntries(tarBytes);
        buffer.value = tarBytes;
        tarEntries.value = new Map(entries.map((e) => [e.path, e]));
        tree.value = buildArchiveTree(entries);
      } else {
        const entries = listZipEntries(bytes);
        buffer.value = bytes;
        tarEntries.value = null;
        tree.value = buildArchiveTree(entries);
      }
      archiveFile.value = file;
      innerPath.value = '';
    } catch (e) {
      buffer.value = null;
      tree.value = null;
      tarEntries.value = null;
      archiveFile.value = null;
      error.value = errorMessage(e);
    } finally {
      busy.value = false;
    }
  }

  /** Navigate to an inner path, or to a virtual item path from the listing. */
  function openPath(path: string) {
    const inner = innerFromVirtualPath(path);
    if (inner == null || !tree.value || !getNodeAt(tree.value, inner)) return;
    innerPath.value = inner;
  }

  function goUp() {
    if (!innerPath.value) return;
    const parts = innerPath.value.split('/').filter(Boolean);
    parts.pop();
    innerPath.value = parts.join('/');
  }

  function close() {
    archiveFile.value = null;
    buffer.value = null;
    tree.value = null;
    tarEntries.value = null;
    innerPath.value = '';
    error.value = null;
  }

  /** Decompress (zip) or slice (tar) one entry's bytes from the already-loaded archive buffer. */
  function extractBlob(inner: string): Blob | null {
    if (!buffer.value) return null;
    try {
      if (tarEntries.value) {
        const entry = tarEntries.value.get(inner);
        if (!entry) throw new Error(t('File not found in archive.'));
        return new Blob([new Uint8Array(extractTarEntry(buffer.value, entry))]);
      }
      const bytes = extractZipEntry(buffer.value, inner);
      return new Blob([new Uint8Array(bytes)]);
    } catch (e) {
      error.value = errorMessage(e);
      return null;
    }
  }

  function downloadInner(item: DavResource) {
    const inner = innerFromVirtualPath(item.path);
    if (inner == null) return;
    const blob = extractBlob(inner);
    if (!blob) return;
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = item.name;
    a.click();
    URL.revokeObjectURL(objectUrl);
  }

  return {
    open,
    archiveFile,
    innerPath,
    items,
    busy,
    error,
    displayPath,
    parentVirtualPath,
    openFromDav,
    openPath,
    goUp,
    close,
    extractBlob,
    downloadInner,
    innerFromVirtualPath,
  };
}
