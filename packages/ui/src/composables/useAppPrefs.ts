import { ref, watch } from 'vue';

export type FileOpenAction = 'preview' | 'download' | 'browser' | 'menu';

export interface AppPrefs {
  fileOpenAction: FileOpenAction;
  doubleClickToOpen: boolean;
  renameOnNameClick: boolean;
  /** Image thumbs at medium (L) size. XL always on, S always off. */
  mediumSizePreviews: boolean;
  /** Two listing panes side by side (Total Commander–style). */
  dualPane: boolean;
}

const LS_KEY = 'wd_prefs';

const DEFAULTS: AppPrefs = {
  fileOpenAction: 'preview',
  doubleClickToOpen: false,
  renameOnNameClick: false,
  mediumSizePreviews: false,
  dualPane: false,
};

function isFileOpenAction(v: unknown): v is FileOpenAction {
  return v === 'preview' || v === 'download' || v === 'browser' || v === 'menu';
}

function readPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<AppPrefs>;
    return {
      fileOpenAction: isFileOpenAction(parsed.fileOpenAction)
        ? parsed.fileOpenAction
        : DEFAULTS.fileOpenAction,
      doubleClickToOpen: !!parsed.doubleClickToOpen,
      renameOnNameClick: !!parsed.renameOnNameClick,
      mediumSizePreviews: !!parsed.mediumSizePreviews,
      dualPane: !!parsed.dualPane,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function persist(prefs: AppPrefs) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore quota */
  }
}

/** App-wide UX preferences (click behavior, etc.) — localStorage-backed. */
export function useAppPrefs() {
  const prefs = ref<AppPrefs>(readPrefs());

  watch(
    prefs,
    (v) => persist(v),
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

  function setDualPane(on: boolean) {
    prefs.value = { ...prefs.value, dualPane: on };
  }

  function reset() {
    prefs.value = { ...DEFAULTS };
  }

  return {
    prefs,
    setFileOpenAction,
    setDoubleClickToOpen,
    setRenameOnNameClick,
    setMediumSizePreviews,
    setDualPane,
    reset,
  };
}
