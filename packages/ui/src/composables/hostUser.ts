/**
 * Live username from WebDAV FS `/config-js` (`var userName = '…'`).
 * Prefer this over stale localStorage when the browser holds Basic Auth.
 */
export function readHostUserName(): string {
  if (typeof window === 'undefined') return '';
  const w = window as Window & { userName?: unknown };
  return typeof w.userName === 'string' ? w.userName.trim() : '';
}

/**
 * Account label for the user menu / logout chrome.
 * Order matches modern WebDAV FS client: host config → AppConfig → saved server.
 */
export function resolveAccountUserName(opts: {
  hostUser?: string | null;
  configUser?: string | null;
  storedUser?: string | null;
  sessionUser?: string | null;
}): string {
  return (
    opts.sessionUser?.trim() ||
    opts.hostUser?.trim() ||
    opts.configUser?.trim() ||
    opts.storedUser?.trim() ||
    ''
  );
}
