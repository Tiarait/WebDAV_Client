import { computed, nextTick, ref, watch, type Ref } from 'vue';
import { ensureDirSlash } from '../tree/types.js';

const DEFAULT_MAX = 64;

export interface PathHistoryOptions {
  /** Soft cap on remembered entries. */
  max?: number;
  /**
   * When true, path changes realign the cursor (or append) without wiping
   * the forward stack as a fresh user navigation — used while dual-pane
   * path-sync is mirroring the other pane.
   */
  suppress?: () => boolean;
}

function normalizePath(p: string): string {
  return ensureDirSlash(p || '/') || '/';
}

/**
 * Browser-like Back/Forward stack for a folder path.
 * Records path changes from `path` unless `goBack` / `goForward` is in flight,
 * or `suppress()` is true (sync mirror).
 */
export function usePathHistory(
  path: Ref<string>,
  opts: PathHistoryOptions = {},
) {
  const max = opts.max ?? DEFAULT_MAX;
  const stack = ref<string[]>([]);
  const index = ref(-1);
  let applying = false;

  function trimToMax() {
    if (stack.value.length <= max) return;
    const drop = stack.value.length - max;
    stack.value = stack.value.slice(drop);
    index.value = Math.max(0, index.value - drop);
  }

  function record(next: string) {
    if (index.value >= 0 && stack.value[index.value] === next) return;
    if (index.value < stack.value.length - 1) {
      stack.value = stack.value.slice(0, index.value + 1);
    }
    stack.value.push(next);
    index.value = stack.value.length - 1;
    trimToMax();
  }

  /** Mirror / external path change: keep forward entries when possible. */
  function realign(next: string) {
    if (index.value >= 0 && stack.value[index.value] === next) return;
    const found = stack.value.lastIndexOf(next);
    if (found >= 0) {
      index.value = found;
      return;
    }
    record(next);
  }

  watch(
    path,
    (raw) => {
      const next = normalizePath(raw);
      if (applying) return;
      if (opts.suppress?.()) {
        realign(next);
        return;
      }
      record(next);
    },
    { immediate: true },
  );

  const canGoBack = computed(() => index.value > 0);
  const canGoForward = computed(
    () => index.value >= 0 && index.value < stack.value.length - 1,
  );

  async function applyAt(
    nextIndex: number,
    navigate: (path: string) => void | Promise<void>,
  ): Promise<boolean> {
    if (nextIndex < 0 || nextIndex >= stack.value.length) return false;
    const target = stack.value[nextIndex]!;
    index.value = nextIndex;
    applying = true;
    try {
      await navigate(target);
      // Let the path watcher flush while still suppressed (default flush is 'pre').
      await nextTick();
      return true;
    } finally {
      applying = false;
      const cur = normalizePath(path.value);
      if (stack.value[index.value] !== cur) realign(cur);
    }
  }

  async function goBack(
    navigate: (path: string) => void | Promise<void>,
  ): Promise<boolean> {
    if (!canGoBack.value) return false;
    return applyAt(index.value - 1, navigate);
  }

  async function goForward(
    navigate: (path: string) => void | Promise<void>,
  ): Promise<boolean> {
    if (!canGoForward.value) return false;
    return applyAt(index.value + 1, navigate);
  }

  /** Drop history (e.g. server switch) and seed with the current path. */
  function reset(seed?: string) {
    const next = normalizePath(seed ?? path.value);
    stack.value = [next];
    index.value = 0;
  }

  return {
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    reset,
  };
}

export type PathHistory = ReturnType<typeof usePathHistory>;
