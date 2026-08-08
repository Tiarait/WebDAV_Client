import {
  hrefToPath,
  isPhantomMountUri,
  normalizeBaseUrl,
  resolveHref,
} from './paths.js';
import {
  itemDisplayName,
  parseEtag,
  parseQuota,
  pickCreated,
  pickModified,
} from './props.js';
import type { DavResource, SyncCollectionResult } from './types.js';
import {
  elementsByLocalName,
  firstByLocalName,
  hasCollection,
  textByLocalName,
} from './xml.js';

function pickPropstat(node: Element): Element | null {
  let chosen: Element | null = null;
  for (const propstat of elementsByLocalName(node, 'propstat')) {
    const status = firstByLocalName(propstat, 'status')?.textContent ?? '';
    if (/200/.test(status) || /404/.test(status)) chosen = propstat;
  }
  return chosen || firstByLocalName(node, 'propstat');
}

function responseStatus(node: Element): number | null {
  const top = firstByLocalName(node, 'status')?.textContent ?? '';
  const m = top.match(/(\d{3})/);
  return m ? parseInt(m[1], 10) : null;
}

function parseHasPreview(node: Element): boolean | null {
  const raw = textByLocalName(node, 'has-preview');
  if (raw == null) return null;
  const v = raw.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes') return true;
  if (v === '0' || v === 'false' || v === 'no') return false;
  return null;
}

function resourceFromNode(
  node: Element,
  itemHref: string,
  baseUrl: string,
): DavResource {
  const path = hrefToPath(itemHref, baseUrl);
  const isDir = hasCollection(node);
  const sizeRaw = textByLocalName(node, 'getcontentlength');
  const childRaw = textByLocalName(node, 'childcount');
  const childCount = childRaw != null ? parseInt(childRaw, 10) : null;
  const quota = parseQuota(node);

  return {
    href: itemHref,
    path,
    name: itemDisplayName(node, itemHref),
    isDir,
    size: sizeRaw != null ? parseInt(sizeRaw, 10) : null,
    mime: textByLocalName(node, 'getcontenttype'),
    etag: parseEtag(node),
    modified: pickModified(node),
    created: pickCreated(node),
    permissions: textByLocalName(node, 'permissions'),
    childCount: isDir && Number.isFinite(childCount) ? childCount : null,
    hasPreview: isDir ? null : parseHasPreview(node),
    ...quota,
  };
}

export function parseSyncToken(node: Element): string | null {
  const raw = textByLocalName(node, 'sync-token');
  return raw?.trim() || null;
}

/** Parse 207 Multi-Status sync-collection REPORT XML. */
export function parseSyncCollectionXml(
  folderUrl: string,
  xmlText: string,
  baseUrl: string,
): SyncCollectionResult {
  const base = normalizeBaseUrl(baseUrl);
  const folderHref = resolveHref(folderUrl, base);
  const folderPath = hrefToPath(folderHref, base);

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const changed: DavResource[] = [];
  const deletedPaths: string[] = [];
  let self: DavResource | null = null;
  let syncToken: string | null = null;

  for (const node of elementsByLocalName(doc, 'response')) {
    const hrefText = firstByLocalName(node, 'href')?.textContent;
    if (!hrefText) continue;

    const itemHref = resolveHref(hrefText, base);
    const itemPath = hrefToPath(itemHref, base);
    const isCollectionSelf =
      itemPath.replace(/\/+$/, '') === folderPath.replace(/\/+$/, '');

    const status = responseStatus(node);
    if (status === 404) {
      if (!isCollectionSelf) deletedPaths.push(itemPath);
      continue;
    }

    const propstat = pickPropstat(node);
    if (!propstat) continue;

    if (isCollectionSelf) {
      self = resourceFromNode(propstat, itemHref, base);
      syncToken = parseSyncToken(propstat) ?? syncToken;
      continue;
    }

    if (isPhantomMountUri(itemHref, folderHref, base)) continue;
    changed.push(resourceFromNode(propstat, itemHref, base));
  }

  changed.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return {
    path: folderPath || '/',
    self,
    changed,
    deletedPaths,
    syncToken,
  };
}
