/** PROPFIND bodies and response prop helpers (ported from pred webdav-props). */

import { textByLocalName } from './xml.js';

export const PROPFIND_LISTING_XML =
  '<?xml version="1.0"?>' +
  '<D:propfind xmlns:D="DAV:" xmlns:Z="urn:schemas-microsoft-com:" xmlns:oc="http://owncloud.org/ns">' +
  '<D:prop>' +
  '<D:getlastmodified/><D:creationdate/><D:getcontenttype/><D:getcontentlength/><D:getetag/>' +
  '<D:resourcetype/><D:displayname/><D:childcount/><D:sync-token/><oc:permissions/><oc:has-preview/>' +
  '<D:quota-available-bytes/><D:quota-used-bytes/>' +
  '<Z:Win32LastModifiedTime/><Z:Win32CreationTime/>' +
  '</D:prop></D:propfind>';

/** RFC 6578 sync-collection REPORT body (sync-level 1, direct children). */
export function syncCollectionXml(syncToken?: string | null): string {
  let body =
    '<?xml version="1.0"?>' +
    '<D:sync-collection xmlns:D="DAV:" xmlns:Z="urn:schemas-microsoft-com:" xmlns:oc="http://owncloud.org/ns">' +
    '<D:sync-level>1</D:sync-level>' +
    '<D:prop>' +
    '<D:getlastmodified/><D:creationdate/><D:getcontenttype/><D:getcontentlength/><D:getetag/>' +
    '<D:resourcetype/><D:displayname/><D:childcount/><oc:permissions/><oc:has-preview/>' +
    '<D:quota-available-bytes/><D:quota-used-bytes/>' +
    '<Z:Win32LastModifiedTime/><Z:Win32CreationTime/>' +
    '</D:prop>';
  if (syncToken) {
    body += `<D:sync-token>${escapeXml(syncToken)}</D:sync-token>`;
  }
  body += '</D:sync-collection>';
  return body;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const PROPFIND_META_XML =
  '<?xml version="1.0"?>' +
  '<D:propfind xmlns:D="DAV:" xmlns:Z="urn:schemas-microsoft-com:" xmlns:oc="http://owncloud.org/ns">' +
  '<D:prop>' +
  '<D:getcontentlength/><D:getlastmodified/><D:creationdate/><D:getcontenttype/><D:getetag/><oc:permissions/><oc:has-preview/>' +
  '<D:quota-available-bytes/><D:quota-used-bytes/>' +
  '<Z:Win32LastModifiedTime/><Z:Win32CreationTime/>' +
  '</D:prop></D:propfind>';

export function findProp(response: Element, ...localNames: string[]): string | null {
  return textByLocalName(response, ...localNames);
}

export function parseWebDavDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(String(raw).trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

export function pickModified(response: Element): Date | null {
  return parseWebDavDate(findProp(response, 'getlastmodified', 'Win32LastModifiedTime'));
}

export function pickCreated(response: Element): Date | null {
  return parseWebDavDate(findProp(response, 'creationdate', 'Win32CreationTime'));
}

export function parseEtag(response: Element): string | null {
  return findProp(response, 'getetag');
}

export function parseQuota(response: Element): {
  quotaAvailable: number | null;
  quotaUsed: number | null;
} {
  const availableRaw = findProp(response, 'quota-available-bytes');
  const usedRaw = findProp(response, 'quota-used-bytes');
  const available = availableRaw != null ? parseInt(availableRaw, 10) : null;
  const used = usedRaw != null ? parseInt(usedRaw, 10) : null;
  return {
    quotaAvailable: Number.isFinite(available) ? available : null,
    quotaUsed: Number.isFinite(used) ? used : null,
  };
}

export function itemDisplayName(response: Element, itemUri: string): string {
  const fromProp = findProp(response, 'displayname');
  if (fromProp) return fromProp;
  try {
    const path = new URL(itemUri).pathname.replace(/\/+$/, '');
    const seg = path.split('/').pop() || '';
    return decodeURIComponent(seg);
  } catch {
    return decodeURIComponent(
      String(itemUri || '')
        .replace(/\/+$/, '')
        .split('/')
        .pop() || '',
    );
  }
}

export function sameInstant(a: Date | null, b: Date | null, ms = 1000): boolean {
  if (!a || !b) return false;
  return Math.abs(+a - +b) <= ms;
}
