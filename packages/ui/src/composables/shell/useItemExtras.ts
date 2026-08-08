import { ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import type { Platform } from '@webdav-client/platform-api';
import { archiveSummaryToMetaRows } from '../../archive/archiveMeta.js';
import {
  archiveKindLabel,
  gzipInnerFileName,
  isBrowsableArchive,
  isPlainGzipFile,
  isUnsupportedArchive,
} from '../../archive/formatDetect.js';
import { peekArchiveTree } from '../../archive/peekTree.js';
import { previewKind } from '../../preview/types.js';
import { resolveMediaElementUrl } from '../../preview/streamUrl.js';
import { t } from '../../i18n/index.js';
import {
  isSvgName,
  probeImageExtraMeta,
  probeMediaExtraMeta,
  probePdfExtraMeta,
  probeSvgExtraMeta,
  probeTextExtraMeta,
  type MetaUpdate,
} from '../../preview/metaProbe.js';

export interface FolderPropsMeta {
  type: string | null;
  permissions: string | null;
  modified: Date | null;
  created: Date | null;
  etag: string | null;
  quotaAvailable: number | null;
  quotaUsed: number | null;
}

export interface FolderPropsStats {
  files: number;
  folders: number;
  size: number;
}

export interface PropsExtraRow {
  key: string;
  label: string;
  value: string;
}

export interface FolderPropsState {
  open: boolean;
  item: DavResource | null;
  /**
   * Selected resources for this sheet.
   * Length 1 → single-item mode (same as `item`).
   * Length > 1 → Windows-style aggregate properties.
   */
  selection: DavResource[];
  meta: FolderPropsMeta | null;
  stats: FolderPropsStats;
  /** Client-probed rows (dimensions, duration, EXIF, …) — pred preview-meta-probe. */
  extras: PropsExtraRow[];
  busy: boolean;
  /** Server display name for Path row. */
  serverLabel: string | null;
}

/** Skip probes only for absurd sizes; Range/stream paths stay cheap. */
const PROBE_SIZE_LIMIT = 512 * 1024 * 1024;
const TEXT_PROBE_BYTES = 512 * 1024;
const IMAGE_PROBE_BYTES = 64 * 1024;
const PDF_PROBE_BYTES = 1024;
/** Media element metadata can hang (auth/Range); never block the sheet forever. */
const MEDIA_PROBE_TIMEOUT_MS = 8_000;

function emptyState(): FolderPropsState {
  return {
    open: false,
    item: null,
    selection: [],
    meta: null,
    stats: { files: 0, folders: 0, size: 0 },
    extras: [],
    busy: false,
    serverLabel: null,
  };
}

export interface ItemExtrasDeps {
  getClient: () => DavClient | null;
  openEdit: (item: DavResource) => void | Promise<void>;
  platform?: Platform | null;
}

function upsertExtra(list: PropsExtraRow[], id: string, label: string, value: string): PropsExtraRow[] {
  if (value == null || value === '') return list.filter((r) => r.key !== id);
  const next = [...list];
  const i = next.findIndex((r) => r.key === id);
  if (i >= 0) next[i] = { key: id, label, value };
  else next.push({ key: id, label, value });
  return next;
}

function resolveRemote(
  client: DavClient,
  path: string,
  platform?: Platform | null,
): { url: string; headers: Record<string, string> } {
  const prepared = client.prepareGet(path);
  if (platform?.adaptBrowserDavRequest) {
    return platform.adaptBrowserDavRequest(prepared.url, prepared.headers);
  }
  return prepared;
}

/**
 * Range/partial GET through DavClient transport (cookie proxy / auth) —
 * same path preview uses. Raw `fetch(prepareGet)` often hangs or 401s here.
 */
async function fetchProbeBytes(
  client: DavClient,
  path: string,
  endInclusive: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const want = endInclusive + 1;
  const resp = await client.request('GET', path, {
    signal,
    cache: 'no-store',
    headers: {
      Range: `bytes=0-${endInclusive}`,
      'Cache-Control': 'no-cache',
    },
  });
  if (resp.status !== 206 && resp.status !== 200) {
    try {
      await resp.body?.cancel();
    } catch {
      /* ignore */
    }
    throw new Error(`HTTP ${resp.status}`);
  }
  const reader = resp.body?.getReader();
  if (!reader) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    return buf.byteLength > want ? buf.subarray(0, want) : buf;
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (received < want) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      received += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* ignore */
    }
  }
  const out = new Uint8Array(Math.min(received, want));
  let offset = 0;
  for (const c of chunks) {
    if (offset >= out.byteLength) break;
    const n = Math.min(c.byteLength, out.byteLength - offset);
    out.set(c.subarray(0, n), offset);
    offset += n;
  }
  return out;
}

/** Dimensions from already-fetched bytes — no second unauthenticated GET. */
async function probeImageDimensions(
  bytes: Uint8Array,
  item: DavResource,
  update: MetaUpdate,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted || !bytes.byteLength) return;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: item.mime || 'application/octet-stream',
  });
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob);
      try {
        if (!signal.aborted && bmp.width && bmp.height) {
          update('dimensions', t('Dimensions'), `${bmp.width}×${bmp.height}`);
        }
      } finally {
        bmp.close();
      }
      return;
    }
  } catch {
    /* partial decode (Range head) — fall through to Image + blob URL */
  }
  await new Promise<void>((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve();
    };
    const timer = window.setTimeout(done, MEDIA_PROBE_TIMEOUT_MS);
    img.onload = () => {
      if (!signal.aborted && img.naturalWidth && img.naturalHeight) {
        probeMediaExtraMeta(img, { size: item.size, mime: item.mime }, item.mime || 'image/*', update);
      }
      window.clearTimeout(timer);
      done();
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      done();
    };
    if (signal.aborted) {
      window.clearTimeout(timer);
      done();
      return;
    }
    img.src = url;
    signal.addEventListener('abort', () => {
      window.clearTimeout(timer);
      done();
    }, { once: true });
  });
}

function probeMediaElement(
  kind: 'audio' | 'video',
  remoteUrl: string,
  item: DavResource,
  update: MetaUpdate,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      el.removeAttribute('src');
      try {
        el.load();
      } catch {
        /* ignore */
      }
      resolve();
    };
    const timer = window.setTimeout(done, MEDIA_PROBE_TIMEOUT_MS);
    el.onloadedmetadata = () => {
      probeMediaExtraMeta(
        el,
        { size: item.size, mime: item.mime },
        item.mime || (kind === 'audio' ? 'audio/*' : 'video/*'),
        update,
      );
      window.clearTimeout(timer);
      done();
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      done();
    };
    if (signal.aborted) {
      window.clearTimeout(timer);
      done();
      return;
    }
    el.src = remoteUrl;
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        done();
      },
      { once: true },
    );
  });
}

async function probeFileExtras(
  client: DavClient,
  item: DavResource,
  signal: AbortSignal,
  onUpdate: (rows: PropsExtraRow[]) => void,
  platform?: Platform | null,
): Promise<void> {
  if (item.size != null && item.size > PROBE_SIZE_LIMIT) return;

  if (!item.isDir && isBrowsableArchive(item.name)) {
    const remote = resolveRemote(client, item.path, platform);
    let peekClose: (() => Promise<void>) | null = null;
    try {
      const peek = await peekArchiveTree(client, item, { remote, signal });
      peekClose = peek.close;
      if (signal.aborted) return;
      onUpdate(archiveSummaryToMetaRows(peek.summary));
    } finally {
      await peekClose?.().catch(() => {});
    }
    return;
  }

  if (!item.isDir && (isUnsupportedArchive(item.name) || isPlainGzipFile(item.name))) {
    const label = archiveKindLabel(item.name);
    let rows: PropsExtraRow[] = [];
    if (label) {
      rows = upsertExtra(rows, 'archiveFormat', t('Format'), label);
    }
    if (isUnsupportedArchive(item.name)) {
      rows = upsertExtra(
        rows,
        'archiveNote',
        t('Note'),
        t(
          'This archive format cannot be browsed in the app. Download the file to open it.',
        ),
      );
    } else {
      const inner = gzipInnerFileName(item.name);
      if (inner) {
        rows = upsertExtra(rows, 'archiveContents', t('Contents'), inner);
      }
    }
    onUpdate(rows);
    return;
  }

  const kind = previewKind(item);
  if (!kind) return;

  const prepared = client.prepareGet(item.path);
  const adapted = resolveRemote(client, item.path, platform);
  const mediaUrl = resolveMediaElementUrl(prepared, adapted) || adapted.url;
  let rows: PropsExtraRow[] = [];
  const update: MetaUpdate = (id, label, value) => {
    rows = upsertExtra(rows, id, label, value);
    onUpdate(rows);
  };

  if (kind === 'audio' || kind === 'video') {
    await probeMediaElement(kind, mediaUrl, item, update, signal);
    return;
  }

  if (kind === 'text') {
    const bytes = await fetchProbeBytes(client, item.path, TEXT_PROBE_BYTES - 1, signal);
    if (signal.aborted) return;
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    probeTextExtraMeta(text, update, { mime: item.mime, type: item.mime || undefined });
    if (isSvgName(item.name, item.mime)) probeSvgExtraMeta(text, update);
    return;
  }

  if (kind === 'pdf') {
    const bytes = await fetchProbeBytes(client, item.path, PDF_PROBE_BYTES - 1, signal);
    if (signal.aborted) return;
    probePdfExtraMeta(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, update);
    return;
  }

  if (kind === 'image') {
    if (isSvgName(item.name, item.mime)) {
      const bytes = await fetchProbeBytes(client, item.path, TEXT_PROBE_BYTES - 1, signal);
      if (signal.aborted) return;
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      probeSvgExtraMeta(text, update);
      await probeImageDimensions(bytes, item, update, signal);
    } else {
      const bytes = await fetchProbeBytes(client, item.path, IMAGE_PROBE_BYTES - 1, signal);
      if (signal.aborted) return;
      probeImageExtraMeta(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        update,
      );
      await probeImageDimensions(bytes, item, update, signal);
    }
  }
}

/**
 * Properties sheet state + edit action dispatch.
 * Split out of useBrowserApp to keep it from growing further.
 */
export function useItemExtras(deps: ItemExtrasDeps) {
  const { getClient, openEdit, platform } = deps;

  const folderProps = ref<FolderPropsState>(emptyState());
  let scanAbort: AbortController | null = null;

  function closeProperties() {
    scanAbort?.abort();
    scanAbort = null;
    folderProps.value = emptyState();
  }

  async function scanTree(client: DavClient, path: string, signal: AbortSignal): Promise<void> {
    const listing = await client.list(path, 1, signal);
    for (const child of listing.items) {
      if (signal.aborted) return;
      if (child.isDir) {
        folderProps.value.stats.folders += 1;
        await scanTree(client, child.path, signal);
      } else {
        folderProps.value.stats.files += 1;
        if (child.size) folderProps.value.stats.size += child.size;
      }
    }
  }

  async function requestProperties(
    item: DavResource,
    opts: { serverLabel?: string | null } = {},
  ) {
    const client = getClient();
    if (!client) return;
    scanAbort?.abort();
    const abort = new AbortController();
    scanAbort = abort;
    folderProps.value = {
      open: true,
      item,
      selection: [item],
      meta: null,
      stats: { files: 0, folders: 0, size: 0 },
      extras: [],
      busy: true,
      serverLabel: opts.serverLabel ?? null,
    };

    try {
      const stat = await client.stat(item.path, abort.signal);
      if (!abort.signal.aborted && stat) {
        // Prefer live Depth-0 resource over the listing snapshot (size/mtime/etag).
        folderProps.value = {
          ...folderProps.value,
          item: stat,
          selection: [stat],
          meta: {
            type: stat.mime,
            permissions: stat.permissions,
            modified: stat.modified,
            created: stat.created,
            etag: stat.etag,
            quotaAvailable: stat.quotaAvailable,
            quotaUsed: stat.quotaUsed,
          },
        };
      }
    } catch {
      /* fields already populated from the listing item are shown as fallback */
    }

    try {
      if (abort.signal.aborted) return;
      if (item.isDir) {
        try {
          await scanTree(client, item.path, abort.signal);
        } catch {
          /* aborted (sheet closed) or a subfolder failed — partial stats are fine */
        }
      } else {
        // Don't block the sheet on content probes (text Range GET can hang on some
        // servers/proxies). Show core props immediately; extras fill in when ready.
        if (scanAbort === abort) {
          folderProps.value = { ...folderProps.value, busy: false };
        }
        const probeAbort = new AbortController();
        const onSheetAbort = () => probeAbort.abort();
        abort.signal.addEventListener('abort', onSheetAbort, { once: true });
        const probeTimer = window.setTimeout(() => probeAbort.abort(), 12_000);
        try {
          await probeFileExtras(
            client,
            item,
            probeAbort.signal,
            (rows) => {
              if (scanAbort === abort && !abort.signal.aborted) {
                folderProps.value = { ...folderProps.value, extras: rows };
              }
            },
            platform,
          );
        } catch {
          /* probe best-effort */
        } finally {
          window.clearTimeout(probeTimer);
          abort.signal.removeEventListener('abort', onSheetAbort);
        }
        return;
      }
    } finally {
      if (scanAbort === abort) {
        folderProps.value = { ...folderProps.value, busy: false };
      }
    }
  }

  /**
   * Aggregate properties for a multi-selection (Windows Explorer style):
   * sum sizes, recursively scan selected folders, show common location.
   */
  async function requestPropertiesMany(
    items: DavResource[],
    opts: { serverLabel?: string | null } = {},
  ) {
    const list = items.filter(Boolean);
    if (!list.length) return;
    if (list.length === 1) {
      await requestProperties(list[0]!, opts);
      return;
    }

    const client = getClient();
    if (!client) return;
    scanAbort?.abort();
    const abort = new AbortController();
    scanAbort = abort;

    folderProps.value = {
      open: true,
      item: null,
      selection: list.slice(),
      meta: null,
      stats: { files: 0, folders: 0, size: 0 },
      extras: [],
      busy: true,
      serverLabel: opts.serverLabel ?? null,
    };

    try {
      for (const entry of list) {
        if (abort.signal.aborted) return;
        if (entry.isDir) {
          await scanTree(client, entry.path, abort.signal);
        } else {
          folderProps.value.stats.files += 1;
          if (entry.size) folderProps.value.stats.size += entry.size;
        }
      }
    } catch {
      /* aborted or partial scan — show what we have */
    } finally {
      if (scanAbort === abort) {
        folderProps.value = { ...folderProps.value, busy: false };
      }
    }
  }

  /** Opens the text editor sheet (PUT + If-Match). */
  function requestEdit(item: DavResource) {
    void openEdit(item);
  }

  return {
    folderProps,
    requestProperties,
    requestPropertiesMany,
    closeProperties,
    requestEdit,
  };
}
