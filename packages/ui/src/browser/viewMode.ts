import { ref, watch } from 'vue';

export type ViewMode = 'list' | 'grid';
/** Listing density: S compact, L default (current), XL preview-like. */
export type ViewSize = 'S' | 'L' | 'XL';

function modeKey(suffix?: string) {
  return suffix ? `view_mode_${suffix}` : 'view_mode';
}

function sizeKey(suffix?: string) {
  return suffix ? `view_size_${suffix}` : 'view_size';
}

function readViewMode(suffix?: string): ViewMode {
  try {
    const v = localStorage.getItem(modeKey(suffix));
    if (v === 'list' || v === 'grid') return v;
  } catch {
    /* ignore */
  }
  return 'grid';
}

function readViewSize(suffix?: string): ViewSize {
  try {
    const v = localStorage.getItem(sizeKey(suffix));
    if (v === 'S' || v === 'L' || v === 'XL') return v;
  } catch {
    /* ignore */
  }
  return 'L';
}

function persistMode(mode: ViewMode, suffix?: string) {
  try {
    localStorage.setItem(modeKey(suffix), mode);
  } catch {
    /* ignore */
  }
}

function persistSize(size: ViewSize, suffix?: string) {
  try {
    localStorage.setItem(sizeKey(suffix), size);
  } catch {
    /* ignore */
  }
}

/**
 * Listing list/grid + density.
 * Pass `suffix` (e.g. `'b'`) for a second dual-pane column with its own storage.
 */
export function useViewMode(suffix?: string) {
  const viewMode = ref<ViewMode>(readViewMode(suffix));
  const viewSize = ref<ViewSize>(readViewSize(suffix));

  watch(viewMode, (m) => persistMode(m, suffix));
  watch(viewSize, (s) => persistSize(s, suffix));

  function toggle() {
    viewMode.value = viewMode.value === 'list' ? 'grid' : 'list';
  }

  function setViewMode(mode: ViewMode) {
    viewMode.value = mode;
  }

  function setViewSize(size: ViewSize) {
    viewSize.value = size;
  }

  function reset() {
    viewMode.value = 'grid';
    viewSize.value = 'L';
  }

  return { viewMode, viewSize, toggle, setViewMode, setViewSize, reset };
}
