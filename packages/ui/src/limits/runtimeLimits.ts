/**
 * Runtime byte caps — defaults match raised limits; Settings → Limits overrides.
 * Modules read via getters so prefs can change without restart.
 */

export interface RuntimeLimits {
  editorSoftBytes: number;
  editorHardBytes: number;
  previewBlobBytes: number;
  archiveFullBytes: number;
  downloadBlobBytes: number;
  crossServerSoftBytes: number;
  crossServerBlobBytes: number;
  thumbsBytes: number;
}

const MB = 1024 * 1024;

export const DEFAULT_RUNTIME_LIMITS: RuntimeLimits = {
  editorSoftBytes: 8 * MB,
  editorHardBytes: 32 * MB,
  previewBlobBytes: 256 * MB,
  archiveFullBytes: 256 * MB,
  downloadBlobBytes: 256 * MB,
  crossServerSoftBytes: 256 * MB,
  crossServerBlobBytes: 1024 * MB,
  thumbsBytes: 32 * MB,
};

let current: RuntimeLimits = { ...DEFAULT_RUNTIME_LIMITS };

export function getRuntimeLimits(): RuntimeLimits {
  return current;
}

export function setRuntimeLimits(next: Partial<RuntimeLimits>): void {
  current = { ...current, ...next };
}

export function mbToBytes(mb: number): number {
  return Math.max(0, Math.floor(mb)) * MB;
}

export function bytesToMb(bytes: number): number {
  return Math.max(0, Math.round(bytes / MB));
}

/** Clamp user-facing MiB fields from Settings. */
export function clampLimitMb(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}
