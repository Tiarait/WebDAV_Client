import { computed, nextTick, onMounted, onUnmounted, ref, watch, type ComputedRef, type Ref } from 'vue';
import { bindOutsideDismiss } from './dismissOutside.js';
import { measureMenu, placeAroundAnchor } from './menuPosition.js';

export type PaneCollapsed = 'none' | 'a' | 'b';

const SPLIT_LS = 'wd_pane_split';
const COLLAPSE_LS = 'wd_pane_collapsed';
const SPLIT_MIN = 18;
const SPLIT_MAX = 82;
const PANE_MIN_PX = 300;
const MID_W = 40;

function readSplit(): number {
  try {
    const n = Number(localStorage.getItem(SPLIT_LS));
    if (Number.isFinite(n) && n >= SPLIT_MIN && n <= SPLIT_MAX) return n;
  } catch {
    /* ignore */
  }
  return 50;
}

function readCollapsed(): PaneCollapsed {
  try {
    const v = localStorage.getItem(COLLAPSE_LS);
    if (v === 'a' || v === 'b' || v === 'none') return v;
  } catch {
    /* ignore */
  }
  return 'none';
}

export function useShellPaneLayout(deps: {
  dualPane: ComputedRef<boolean>;
  focusedPane: Ref<'a' | 'b'>;
  pathSync: Ref<boolean>;
  focusPane: (id: 'a' | 'b') => void;
  equalizePathToRight: () => Promise<void>;
  equalizePathToLeft: () => Promise<void>;
  togglePathSync: () => void;
}) {
  const panesRef = ref<HTMLElement | null>(null);
  const paneSplitPct = ref(readSplit());
  const paneCollapsed = ref<PaneCollapsed>(readCollapsed());
  const paneResizing = ref(false);
  const resizeTip = ref<{ x: number; y: number; left: number; right: number } | null>(
    null,
  );
  const dualSideBySide = ref(true);

  const midMenuOpen = ref(false);
  const midMenuEl = ref<HTMLElement | null>(null);
  const midMenuBtnRef = ref<HTMLElement | null>(null);
  const midMenuPos = ref({ top: 0, left: 0 });
  let unbindMidMenuOutside: (() => void) | null = null;

  let resizeMove: ((e: PointerEvent) => void) | null = null;
  let resizeUp: ((e: PointerEvent) => void) | null = null;

  watch(paneSplitPct, (n) => {
    try {
      localStorage.setItem(SPLIT_LS, String(Math.round(n)));
    } catch {
      /* ignore */
    }
  });

  watch(paneCollapsed, (v) => {
    try {
      localStorage.setItem(COLLAPSE_LS, v);
    } catch {
      /* ignore */
    }
  });

  function updateDualFit() {
    const w = panesRef.value?.clientWidth ?? 0;
    const avail = w > 0 ? w : window.innerWidth;
    dualSideBySide.value = avail >= PANE_MIN_PX * 2 + MID_W;
  }

  const panesClass = computed(() => {
    const dual = deps.dualPane.value;
    const sideBySide = dual && dualSideBySide.value;
    return {
      dual,
      compact: dual && !dualSideBySide.value,
      'hide-a':
        dual &&
        (sideBySide ? paneCollapsed.value === 'a' : deps.focusedPane.value !== 'a'),
      'hide-b':
        dual &&
        (sideBySide ? paneCollapsed.value === 'b' : deps.focusedPane.value !== 'b'),
      resizing: paneResizing.value,
    };
  });

  const panesStyle = computed(() =>
    deps.dualPane.value && dualSideBySide.value && paneCollapsed.value === 'none'
      ? { '--pane-a-pct': `${paneSplitPct.value}%` }
      : undefined,
  );

  function onMidLeftClick() {
    if (!dualSideBySide.value) {
      deps.focusPane('a');
      return;
    }
    if (paneCollapsed.value === 'b') {
      paneCollapsed.value = 'none';
      deps.focusPane('b');
      return;
    }
    if (paneCollapsed.value === 'none') {
      paneCollapsed.value = 'a';
      deps.focusPane('b');
    }
  }

  function onMidRightClick() {
    if (!dualSideBySide.value) {
      deps.focusPane('b');
      return;
    }
    if (paneCollapsed.value === 'a') {
      paneCollapsed.value = 'none';
      deps.focusPane('a');
      return;
    }
    if (paneCollapsed.value === 'none') {
      paneCollapsed.value = 'b';
      deps.focusPane('a');
    }
  }

  function closeMidMenu() {
    midMenuOpen.value = false;
  }

  async function openMidMenu() {
    midMenuOpen.value = true;
    await nextTick();
    const btn = midMenuBtnRef.value;
    if (!btn) return;
    const { width, height } = measureMenu(midMenuEl.value, 188, 100);
    midMenuPos.value = placeAroundAnchor(btn.getBoundingClientRect(), width, height, {
      align: 'left',
      gap: 8,
    });
  }

  function toggleMidMenu() {
    if (midMenuOpen.value) closeMidMenu();
    else void openMidMenu();
  }

  watch(midMenuOpen, (isOpen) => {
    unbindMidMenuOutside?.();
    unbindMidMenuOutside = null;
    if (!isOpen) {
      document.body.classList.remove('menu');
      window.removeEventListener('wd-close-popovers', closeMidMenu);
      return;
    }
    document.body.classList.add('menu');
    window.addEventListener('wd-close-popovers', closeMidMenu);
    unbindMidMenuOutside = bindOutsideDismiss(
      (t) =>
        !!(t as HTMLElement | null)?.closest?.(
          '.inline-menu.wd-pane-mid-menu, .wd-pane-mid-eq',
        ),
      closeMidMenu,
    );
  });

  async function onMidEqualizeRight() {
    closeMidMenu();
    await deps.equalizePathToRight();
  }

  async function onMidEqualizeLeft() {
    closeMidMenu();
    await deps.equalizePathToLeft();
  }

  function onMidTogglePathSync() {
    deps.togglePathSync();
  }

  function onPaneResizeStart(e: PointerEvent) {
    if (paneCollapsed.value !== 'none' || !deps.dualPane.value || !dualSideBySide.value) {
      return;
    }
    const root = panesRef.value;
    if (!root) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = root.getBoundingClientRect();
    if (rect.width < PANE_MIN_PX * 2 + MID_W) return;
    const startX = e.clientX;
    const startPct = paneSplitPct.value;
    const minPct = (PANE_MIN_PX / rect.width) * 100;
    const maxPct = ((rect.width - MID_W - PANE_MIN_PX) / rect.width) * 100;
    paneResizing.value = true;
    resizeTip.value = {
      x: e.clientX,
      y: e.clientY,
      left: Math.round(startPct),
      right: Math.round(100 - startPct),
    };
    resizeMove = (ev: PointerEvent) => {
      const dPct = ((ev.clientX - startX) / rect.width) * 100;
      const left = Math.min(maxPct, Math.max(minPct, startPct + dPct));
      paneSplitPct.value = left;
      resizeTip.value = {
        x: ev.clientX,
        y: ev.clientY,
        left: Math.round(left),
        right: Math.round(100 - left),
      };
    };
    resizeUp = () => {
      paneResizing.value = false;
      resizeTip.value = null;
      document.body.classList.remove('wd-pane-resizing');
      if (resizeMove) window.removeEventListener('pointermove', resizeMove);
      if (resizeUp) {
        window.removeEventListener('pointerup', resizeUp);
        window.removeEventListener('pointercancel', resizeUp);
      }
      resizeMove = null;
      resizeUp = null;
    };
    document.body.classList.add('wd-pane-resizing');
    window.addEventListener('pointermove', resizeMove);
    window.addEventListener('pointerup', resizeUp);
    window.addEventListener('pointercancel', resizeUp);
  }

  onMounted(() => {
    const ro = new ResizeObserver(() => updateDualFit());
    watch(
      [panesRef, deps.dualPane],
      ([el]) => {
        ro.disconnect();
        if (el instanceof HTMLElement) {
          ro.observe(el);
          updateDualFit();
        } else {
          updateDualFit();
        }
      },
      { immediate: true },
    );
    window.addEventListener('resize', updateDualFit);
    onUnmounted(() => {
      ro.disconnect();
      window.removeEventListener('resize', updateDualFit);
    });
  });

  watch(deps.dualPane, (on) => {
    if (!on) paneCollapsed.value = 'none';
    nextTick(() => updateDualFit());
  });

  onUnmounted(() => {
    unbindMidMenuOutside?.();
    window.removeEventListener('wd-close-popovers', closeMidMenu);
    document.body.classList.remove('menu');
    if (resizeMove) window.removeEventListener('pointermove', resizeMove);
    if (resizeUp) {
      window.removeEventListener('pointerup', resizeUp);
      window.removeEventListener('pointercancel', resizeUp);
    }
    document.body.classList.remove('wd-pane-resizing');
    resizeTip.value = null;
  });

  return {
    panesRef,
    paneCollapsed,
    paneResizing,
    resizeTip,
    dualSideBySide,
    panesClass,
    panesStyle,
    pathSync: deps.pathSync,
    midMenuOpen,
    midMenuEl,
    midMenuBtnRef,
    midMenuPos,
    onMidLeftClick,
    onMidRightClick,
    toggleMidMenu,
    onMidEqualizeRight,
    onMidEqualizeLeft,
    onMidTogglePathSync,
    onPaneResizeStart,
  };
}
