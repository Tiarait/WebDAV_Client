import { isLoopbackUrl } from '@webdav-client/platform-web';
import { t } from '../i18n/index.js';

/**
 * Loopback (127.0.0.1 / localhost) only works when this page is also on
 * loopback (dev browser → local DAV). From a phone / LAN WebView the proxy
 * would dial the device itself — always fail with 502.
 */
export function assertReachableDavUrl(url: string) {
  if (!isLoopbackUrl(url)) return;
  if (typeof window === 'undefined') return;
  try {
    if (isLoopbackUrl(window.location.origin)) return;
  } catch {
    /* treat as remote page */
  }
  throw new Error(
    `${t('ConnectErrLoopback')}. ${t('ConnectErrLoopbackHint')}`,
  );
}
