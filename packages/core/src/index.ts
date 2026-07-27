export type {
  DavAuth,
  DavClientOptions,
  DavListing,
  DavMoveCopyOptions,
  DavPutOptions,
  DavResource,
  DavTransport,
} from './types.js';

export {
  ensureCollectionUrl,
  formatBytes,
  hrefToPath,
  isPhantomMountUri,
  joinDavUrl,
  joinPath,
  normalizeBaseUrl,
  pathBasename,
  pathParent,
  resolveHref,
} from './paths.js';

export {
  PROPFIND_LISTING_XML,
  PROPFIND_META_XML,
  findProp,
  itemDisplayName,
  parseEtag,
  parseQuota,
  parseWebDavDate,
  pickCreated,
  pickModified,
  sameInstant,
} from './props.js';

export { parsePropfindXml } from './listing.js';

export {
  elementsByLocalName,
  firstByLocalName,
  hasCollection,
  textByLocalName,
} from './xml.js';

export {
  DavClient,
  DavError,
  createDavClient,
  formatDavHttpError,
} from './client.js';
