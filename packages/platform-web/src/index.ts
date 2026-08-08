export { DAV_PROXY_PREFIX, DAV_WEBDAVFS_PROXY_PREFIX } from '@webdav-client/platform-api';
export {
  createWebPlatform,
  resolveDavProxyKind,
  resolvePlatformBaseUrl,
} from './createPlatform.js';
export type { CreateWebPlatformOptions, WebPlatform } from './createPlatform.js';
export {
  createDirectTransport,
  createProxyTransport,
  createWebDavFsProxyTransport,
  resolveWebDavFsUrl,
} from './transport.js';
export {
  clearWebDavFsProxyCookies,
  isLoopbackUrl,
  isWebDavFsProxyEnabled,
  rewriteWebDavFsProxyUrl,
  shouldUseWebDavFsProxy,
  syncWebDavFsProxyCookies,
  urlsEquivalent,
  withWebDavFsProxyMediaParams,
  WEBDAVFS_TARGET_BASE_HEADER,
  WEBDAVFS_TARGET_BASE_QUERY,
} from './webdavFsProxy.js';
export { loadAppConfig } from './loadConfig.js';
export {
  appConfigFromConfigJs,
  isWebDavFsHost,
  mergeAppConfig,
  readConfigJsGlobals,
} from './configJs.js';
export type { ConfigJsGlobals } from './configJs.js';
export { createMemorySecrets } from './secrets.js';
export { canUseSaveFilePicker, isAndroidWebView } from './envDetect.js';
export {
  streamOrBrowserDownload,
  triggerBrowserDownload,
} from './streamDownload.js';
export type { DownloadToFileResult as StreamDownloadResult } from '@webdav-client/platform-api';
