import type { DavListing, DavResource, SyncCollectionResult } from './types.js';

function mergeFolderSelf(
  base: DavResource | null,
  incoming: DavResource | null,
  itemCount: number,
): DavResource | null {
  if (!incoming) {
    if (base?.isDir) return { ...base, childCount: itemCount };
    return base;
  }
  if (!base) return incoming;
  const merged: DavResource = {
    ...base,
    ...(incoming.etag != null ? { etag: incoming.etag } : {}),
    ...(incoming.modified != null ? { modified: incoming.modified } : {}),
    ...(incoming.created != null ? { created: incoming.created } : {}),
    ...(incoming.size != null ? { size: incoming.size } : {}),
    ...(incoming.mime != null ? { mime: incoming.mime } : {}),
    ...(incoming.permissions != null ? { permissions: incoming.permissions } : {}),
    ...(incoming.childCount != null ? { childCount: incoming.childCount } : {}),
    ...(incoming.hasPreview != null ? { hasPreview: incoming.hasPreview } : {}),
    ...(incoming.quotaAvailable != null
      ? { quotaAvailable: incoming.quotaAvailable }
      : {}),
    ...(incoming.quotaUsed != null ? { quotaUsed: incoming.quotaUsed } : {}),
  };
  if (merged.isDir) merged.childCount = itemCount;
  return merged;
}

/** Apply RFC 6578 deltas onto a cached depth-1 listing. */
export function mergeListingDelta(
  base: DavListing,
  delta: SyncCollectionResult,
): DavListing {
  const deleted = new Set(
    delta.deletedPaths.map((p) => p.replace(/\/+$/, '') || '/'),
  );
  const items = base.items.filter(
    (item) => !deleted.has(item.path.replace(/\/+$/, '') || '/'),
  );

  for (const changed of delta.changed) {
    const key = changed.path.replace(/\/+$/, '') || '/';
    const idx = items.findIndex(
      (item) => (item.path.replace(/\/+$/, '') || '/') === key,
    );
    if (idx >= 0) items[idx] = changed;
    else items.push(changed);
  }

  items.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return {
    path: base.path,
    self: mergeFolderSelf(base.self, delta.self, items.length),
    items,
    syncToken: delta.syncToken ?? base.syncToken ?? null,
  };
}
