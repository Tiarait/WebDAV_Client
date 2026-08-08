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
import { parseSyncToken } from './syncCollection.js';
import type { DavListing, DavResource } from './types.js';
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

/** Parse 207 Multi-Status PROPFIND XML into a listing. */
export function parsePropfindXml(
  folderUrl: string,
  xmlText: string,
  baseUrl: string,
): DavListing {
  const base = normalizeBaseUrl(baseUrl);
  const folderHref = resolveHref(folderUrl, base);
  const folderPath = hrefToPath(folderHref, base);

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const items: DavResource[] = [];
  let self: DavResource | null = null;
  let syncToken: string | null = null;

  for (const node of elementsByLocalName(doc, 'response')) {
    const hrefText = firstByLocalName(node, 'href')?.textContent;
    if (!hrefText) continue;
    if (!pickPropstat(node)) continue;

    const itemHref = resolveHref(hrefText, base);
    const itemPath = hrefToPath(itemHref, base);

    if (itemPath.replace(/\/+$/, '') === folderPath.replace(/\/+$/, '')) {
      self = resourceFromNode(node, itemHref, base);
      const propstat = pickPropstat(node);
      if (propstat) syncToken = parseSyncToken(propstat);
      continue;
    }

    if (isPhantomMountUri(itemHref, folderHref, base)) continue;

    items.push(resourceFromNode(node, itemHref, base));
  }

  items.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return { path: folderPath || '/', self, items, syncToken };
}
