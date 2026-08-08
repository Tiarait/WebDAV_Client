/** Shared helpers for the transfer dock (upload + download). */

export type TransferDirection = 'upload' | 'download' | 'xfer';

export type TransferFilter = 'active' | 'finished';

export function isTransferActiveStatus(status: string): boolean {
  return (
    status === 'wait' ||
    status === 'uploading' ||
    status === 'downloading' ||
    status === 'saving' ||
    status === 'copying' ||
    status === 'deleting'
  );
}

export function isTransferFinishedStatus(status: string): boolean {
  return status === 'done' || status === 'failed' || status === 'canceled';
}

/** Rough remaining time from linear progress (seconds), or null if unknown. */
export function etaSeconds(progress: number, startedAt: number | undefined, now = Date.now()): number | null {
  if (!startedAt || progress < 5 || progress >= 100) return null;
  const elapsed = (now - startedAt) / 1000;
  if (elapsed < 1.2) return null;
  const rate = progress / elapsed;
  if (rate <= 0.05) return null;
  return Math.ceil((100 - progress) / rate);
}

export function formatEta(
  seconds: number | null,
  t: (key: string, ...args: Array<string | number>) => string,
): string {
  if (seconds == null) return '';
  if (seconds < 60) return t('%ds left', seconds);
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return s > 0 ? t('%dm %ds left', m, s) : t('%dm left', m);
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm > 0 ? t('%dh %dm left', h, rm) : t('%dh left', h);
}
