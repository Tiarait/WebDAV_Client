import { ref, watch } from 'vue';
import {
  bytesToMb,
  clampLimitMb,
  DEFAULT_RUNTIME_LIMITS,
  mbToBytes,
  setRuntimeLimits,
} from '../limits/runtimeLimits.js';
import {
  applyDateTimeFormatPrefs,
  normalizeDateTimeFormatPrefs,
  type DateFormatPref,
  type TimeFormatPref,
  isDateFormatPref,
  isTimeFormatPref,
} from '../format/dateTimePrefs.js';

export type FileOpenAction = 'preview' | 'download' | 'browser' | 'menu';
export type { DateFormatPref, TimeFormatPref };

/** Size caps in mebibytes — Settings → Limits. */
export interface LimitPrefs {
  editorSoftMb: number;
  editorHardMb: number;
  previewMb: number;
  downloadBlobMb: number;
  crossServerWarnMb: number;
  crossServerBlobMb: number;
  thumbsMb: number;
}

export interface AppPrefs {
  fileOpenAction: FileOpenAction;
  doubleClickToOpen: boolean;
  renameOnNameClick: boolean;
  /** Image / video / audio thumbs at medium (L) size. XL always on, S always off. */
  mediumSizePreviews: boolean;
  /** Show “Back” / `..` parent row at the top of the file listing. */
  showListingBack: boolean;
  /** Two listing panes side by side (Total Commander–style). */
  dualPane: boolean;
  /** Periodic HEAD/OPTIONS probe + floating status pill for the primary server. */
  serverHealthCheck: boolean;
  /** Absolute date layout (sheets + listings when relative is off). */
  dateFormat: DateFormatPref;
  /** Clock for absolute times and “Yesterday, …”. */
  timeFormat: TimeFormatPref;
  /** Listing cards use “2 hours ago” instead of absolute date. */
  relativeDates: boolean;
  limits: LimitPrefs;
}

const LS_KEY = 'wd_prefs';

const DEFAULT_LIMITS: LimitPrefs = {
  editorSoftMb: bytesToMb(DEFAULT_RUNTIME_LIMITS.editorSoftBytes),
  editorHardMb: bytesToMb(DEFAULT_RUNTIME_LIMITS.editorHardBytes),
  previewMb: bytesToMb(DEFAULT_RUNTIME_LIMITS.previewBlobBytes),
  downloadBlobMb: bytesToMb(DEFAULT_RUNTIME_LIMITS.downloadBlobBytes),
  crossServerWarnMb: bytesToMb(DEFAULT_RUNTIME_LIMITS.crossServerSoftBytes),
  crossServerBlobMb: bytesToMb(DEFAULT_RUNTIME_LIMITS.crossServerBlobBytes),
  thumbsMb: bytesToMb(DEFAULT_RUNTIME_LIMITS.thumbsBytes),
};

const DEFAULTS: AppPrefs = {
  fileOpenAction: 'preview',
  doubleClickToOpen: false,
  renameOnNameClick: false,
  mediumSizePreviews: true,
  showListingBack: true,
  dualPane: false,
  serverHealthCheck: false,
  dateFormat: 'locale',
  timeFormat: 'locale',
  relativeDates: true,
  limits: { ...DEFAULT_LIMITS },
};

function isFileOpenAction(v: unknown): v is FileOpenAction {
  return v === 'preview' || v === 'download' || v === 'browser' || v === 'menu';
}

function normalizeLimits(raw: Partial<LimitPrefs> | undefined): LimitPrefs {
  const soft = clampLimitMb(raw?.editorSoftMb, DEFAULT_LIMITS.editorSoftMb, 1, 256);
  let hard = clampLimitMb(raw?.editorHardMb, DEFAULT_LIMITS.editorHardMb, 1, 512);
  if (hard < soft) hard = soft;
  const preview = clampLimitMb(raw?.previewMb, DEFAULT_LIMITS.previewMb, 8, 4096);
  const downloadBlob = clampLimitMb(
    raw?.downloadBlobMb,
    DEFAULT_LIMITS.downloadBlobMb,
    8,
    4096,
  );
  const crossWarn = clampLimitMb(
    raw?.crossServerWarnMb,
    DEFAULT_LIMITS.crossServerWarnMb,
    8,
    4096,
  );
  let crossBlob = clampLimitMb(
    raw?.crossServerBlobMb,
    DEFAULT_LIMITS.crossServerBlobMb,
    32,
    8192,
  );
  if (crossBlob < crossWarn) crossBlob = crossWarn;
  const thumbs = clampLimitMb(raw?.thumbsMb, DEFAULT_LIMITS.thumbsMb, 1, 256);
  return {
    editorSoftMb: soft,
    editorHardMb: hard,
    previewMb: preview,
    downloadBlobMb: downloadBlob,
    crossServerWarnMb: crossWarn,
    crossServerBlobMb: crossBlob,
    thumbsMb: thumbs,
  };
}

export function applyLimitsToRuntime(limits: LimitPrefs): void {
  const previewBytes = mbToBytes(limits.previewMb);
  setRuntimeLimits({
    editorSoftBytes: mbToBytes(limits.editorSoftMb),
    editorHardBytes: mbToBytes(limits.editorHardMb),
    previewBlobBytes: previewBytes,
    archiveFullBytes: previewBytes,
    downloadBlobBytes: mbToBytes(limits.downloadBlobMb),
    crossServerSoftBytes: mbToBytes(limits.crossServerWarnMb),
    crossServerBlobBytes: mbToBytes(limits.crossServerBlobMb),
    thumbsBytes: mbToBytes(limits.thumbsMb),
  });
}

/** Normalize / clamp MiB prefs from Settings or backup JSON. */
export function normalizeLimitPrefs(
  raw: Partial<LimitPrefs> | undefined,
): LimitPrefs {
  return normalizeLimits(raw);
}

function prefsFromParsed(parsed: Partial<AppPrefs> & { limits?: Partial<LimitPrefs> }): AppPrefs {
  const limits = normalizeLimits(parsed.limits);
  const dt = normalizeDateTimeFormatPrefs(parsed);
  return {
    fileOpenAction: isFileOpenAction(parsed.fileOpenAction)
      ? parsed.fileOpenAction
      : DEFAULTS.fileOpenAction,
    doubleClickToOpen: !!parsed.doubleClickToOpen,
    renameOnNameClick: !!parsed.renameOnNameClick,
    mediumSizePreviews:
      parsed.mediumSizePreviews === undefined
        ? DEFAULTS.mediumSizePreviews
        : !!parsed.mediumSizePreviews,
    showListingBack:
      parsed.showListingBack === undefined
        ? DEFAULTS.showListingBack
        : !!parsed.showListingBack,
    dualPane: !!parsed.dualPane,
    serverHealthCheck:
      parsed.serverHealthCheck === undefined
        ? DEFAULTS.serverHealthCheck
        : !!parsed.serverHealthCheck,
    dateFormat: dt.dateFormat,
    timeFormat: dt.timeFormat,
    relativeDates: dt.relativeDates,
    limits,
  };
}

function readPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) {
      applyLimitsToRuntime(DEFAULT_LIMITS);
      applyDateTimeFormatPrefs(DEFAULTS);
      return { ...DEFAULTS, limits: { ...DEFAULT_LIMITS } };
    }
    const parsed = JSON.parse(raw) as Partial<AppPrefs> & { limits?: Partial<LimitPrefs> };
    const prefs = prefsFromParsed(parsed);
    applyLimitsToRuntime(prefs.limits);
    applyDateTimeFormatPrefs(prefs);
    return prefs;
  } catch {
    applyLimitsToRuntime(DEFAULT_LIMITS);
    applyDateTimeFormatPrefs(DEFAULTS);
    return { ...DEFAULTS, limits: { ...DEFAULT_LIMITS } };
  }
}

function persist(prefs: AppPrefs) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore quota */
  }
}

/** App-wide UX preferences (click behavior, limits, etc.) — localStorage-backed. */
export function useAppPrefs() {
  const prefs = ref<AppPrefs>(readPrefs());

  watch(
    prefs,
    (v) => {
      persist(v);
      applyLimitsToRuntime(v.limits);
      applyDateTimeFormatPrefs(v);
    },
    { deep: true },
  );

  function setFileOpenAction(action: FileOpenAction) {
    prefs.value = { ...prefs.value, fileOpenAction: action };
  }

  function setDoubleClickToOpen(on: boolean) {
    prefs.value = { ...prefs.value, doubleClickToOpen: on };
  }

  function setRenameOnNameClick(on: boolean) {
    prefs.value = { ...prefs.value, renameOnNameClick: on };
  }

  function setMediumSizePreviews(on: boolean) {
    prefs.value = { ...prefs.value, mediumSizePreviews: on };
  }

  function setShowListingBack(on: boolean) {
    prefs.value = { ...prefs.value, showListingBack: on };
  }

  function setDualPane(on: boolean) {
    prefs.value = { ...prefs.value, dualPane: on };
  }

  function setServerHealthCheck(on: boolean) {
    prefs.value = { ...prefs.value, serverHealthCheck: on };
  }

  function setDateFormat(dateFormat: DateFormatPref) {
    if (!isDateFormatPref(dateFormat)) return;
    prefs.value = { ...prefs.value, dateFormat };
  }

  function setTimeFormat(timeFormat: TimeFormatPref) {
    if (!isTimeFormatPref(timeFormat)) return;
    prefs.value = { ...prefs.value, timeFormat };
  }

  function setRelativeDates(on: boolean) {
    prefs.value = { ...prefs.value, relativeDates: on };
  }

  function setLimits(patch: Partial<LimitPrefs>) {
    const limits = normalizeLimits({ ...prefs.value.limits, ...patch });
    prefs.value = { ...prefs.value, limits };
  }

  function resetLimits() {
    setLimits({ ...DEFAULT_LIMITS });
  }

  function reset() {
    prefs.value = { ...DEFAULTS, limits: { ...DEFAULT_LIMITS } };
  }

  return {
    prefs,
    setFileOpenAction,
    setDoubleClickToOpen,
    setRenameOnNameClick,
    setMediumSizePreviews,
    setShowListingBack,
    setDualPane,
    setServerHealthCheck,
    setDateFormat,
    setTimeFormat,
    setRelativeDates,
    setLimits,
    resetLimits,
    reset,
  };
}
