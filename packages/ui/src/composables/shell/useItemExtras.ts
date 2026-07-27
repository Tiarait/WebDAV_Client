import { ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { previewKind } from '../../preview/types.js';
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
  meta: FolderPropsMeta | null;
  stats: FolderPropsStats;
  /** Client-probed rows (dimensions, duration, EXIF, …) — pred preview-meta-probe. */
  extras: PropsExtraRow[];
  busy: boolean;
  /** Server display name for Path row. */
  serverLabel: string | null;
}

/** Skip full-file probes for huge media (properties sheet is not a preview). */
const PROBE_SIZE_LIMIT = 32 * 1024 * 1024;
const TEXT_PROBE_LIMIT = 512 * 1024;

function emptyState(): FolderPropsState {
  return {
    open: false,
    item: null,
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
}

function upsertExtra(list: PropsExtraRow[], id: string, label: string, value: string): PropsExtraRow[] {
  if (value == null || value === '') return list.filter((r) => r.key !== id);
  const next = [...list];
  const i = next.findIndex((r) => r.key === id);
  if (i >= 0) next[i] = { key: id, label, value };
  else next.push({ key: id, label, value });
  return next;
}

async function probeFileExtras(
  client: DavClient,
  item: DavResource,
  signal: AbortSignal,
  onUpdate: (rows: PropsExtraRow[]) => void,
): Promise<void> {
  const kind = previewKind(item);
  if (!kind) return;
  if (item.size != null && item.size > PROBE_SIZE_LIMIT) return;

  const res = await client.get(item.path, signal);
  if (signal.aborted) return;
  const blob = await res.blob();
  if (signal.aborted) return;

  let rows: PropsExtraRow[] = [];
  const update: MetaUpdate = (id, label, value) => {
    rows = upsertExtra(rows, id, label, value);
    onUpdate(rows);
  };

  if (kind === 'text') {
    const slice = blob.size > TEXT_PROBE_LIMIT ? blob.slice(0, TEXT_PROBE_LIMIT) : blob;
    const text = await slice.text();
    if (signal.aborted) return;
    probeTextExtraMeta(text, update, { mime: item.mime, type: item.mime || undefined });
    if (isSvgName(item.name, item.mime)) probeSvgExtraMeta(text, update);
    return;
  }

  if (kind === 'pdf') {
    probePdfExtraMeta(await blob.slice(0, 1024).arrayBuffer(), update);
    return;
  }

  if (kind === 'image') {
    if (isSvgName(item.name, item.mime)) {
      probeSvgExtraMeta(await blob.text(), update);
    } else {
      probeImageExtraMeta(await blob.slice(0, 65536).arrayBuffer(), update);
    }
    const url = URL.createObjectURL(blob);
    try {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          probeMediaExtraMeta(img, { size: item.size, mime: item.mime }, item.mime || 'image/*', update);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    return;
  }

  if (kind === 'audio' || kind === 'video') {
    const url = URL.createObjectURL(blob);
    try {
      await new Promise<void>((resolve) => {
        const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
        el.preload = 'metadata';
        el.onloadedmetadata = () => {
          probeMediaExtraMeta(
            el,
            { size: item.size, mime: item.mime },
            item.mime || (kind === 'audio' ? 'audio/*' : 'video/*'),
            update,
          );
          resolve();
        };
        el.onerror = () => resolve();
        el.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/**
 * Properties sheet state + edit action dispatch.
 * Split out of useBrowserApp to keep it from growing further.
 */
export function useItemExtras(deps: ItemExtrasDeps) {
  const { getClient, openEdit } = deps;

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
      meta: null,
      stats: { files: 0, folders: 0, size: 0 },
      extras: [],
      busy: true,
      serverLabel: opts.serverLabel ?? null,
    };

    try {
      const stat = await client.stat(item.path, abort.signal);
      if (abort.signal.aborted) return;
      if (stat) {
        folderProps.value.meta = {
          type: stat.mime,
          permissions: stat.permissions,
          modified: stat.modified,
          created: stat.created,
          etag: stat.etag,
          quotaAvailable: stat.quotaAvailable,
          quotaUsed: stat.quotaUsed,
        };
      }
    } catch {
      /* fields already populated from the listing item are shown as fallback */
    }

    if (item.isDir) {
      try {
        await scanTree(client, item.path, abort.signal);
      } catch {
        /* aborted (sheet closed) or a subfolder failed — partial stats are fine */
      }
    } else {
      try {
        await probeFileExtras(client, item, abort.signal, (rows) => {
          if (!abort.signal.aborted) {
            folderProps.value = { ...folderProps.value, extras: rows };
          }
        });
      } catch {
        /* probe best-effort */
      }
    }

    if (!abort.signal.aborted) folderProps.value = { ...folderProps.value, busy: false };
  }

  /** Opens the text editor sheet (PUT + If-Match). */
  function requestEdit(item: DavResource) {
    void openEdit(item);
  }

  return { folderProps, requestProperties, closeProperties, requestEdit };
}
