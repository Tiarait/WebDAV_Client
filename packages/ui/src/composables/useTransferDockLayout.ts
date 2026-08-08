import {
  computed,
  onUnmounted,
  ref,
  toValue,
  watch,
  type ComputedRef,
  type Ref,
} from 'vue';
import type { TransferFilter } from '../dav/transferUi.js';

export type TransferDockMode = 'mini' | 'panel' | 'expanded';

const PANEL_W_DEFAULT = 400;
const PANEL_W_MIN = 320;
const PANEL_W_MAX = 720;
const PANEL_H_DEFAULT = 340;
const PANEL_H_MIN = 220;
const PANEL_H_MAX = 720;
const EXPANDED_W_DEFAULT = 720;
const EXPANDED_W_MIN = 480;
const EXPANDED_W_MAX = 960;
const EXPANDED_H_DEFAULT = 480;
const MINI_W = 280;
const MINI_H = 52;

type Source<T> = Ref<T> | ComputedRef<T> | (() => T);
type MiniSlot = 'bl' | 'br' | 'bc';

export function useTransferDockLayout(opts: {
  osDropHover: Source<boolean>;
  expandRequest: Source<number>;
  visible: Source<boolean>;
  hasActive: Source<boolean>;
  hasFinished: Source<boolean>;
  filter: Ref<TransferFilter>;
  /** Dual-pane: clear pane status strips + prefer BR away from mid gutter / health. */
  dualPane?: Source<boolean>;
}) {
  const mode = ref<TransferDockMode>('panel');
  const left = ref(0);
  const top = ref(0);
  const panelW = ref(PANEL_W_DEFAULT);
  const panelH = ref(PANEL_H_DEFAULT);
  const expandedW = ref(EXPANDED_W_DEFAULT);
  const expandedH = ref(EXPANDED_H_DEFAULT);
  const positioned = ref(false);
  const userPinnedExpanded = ref(false);
  const miniSlot = ref<MiniSlot>('br');
  const dragged = ref(false);
  const interacting = ref(false);

  let dragMove: { ox: number; oy: number; sl: number; st: number } | null = null;
  let dragResize: {
    ox: number;
    oy: number;
    sw: number;
    sh: number;
    right: number;
    edges: { left?: boolean; bottom?: boolean };
  } | null = null;

  /** Extra bottom inset when pane status footers are visible (dual-pane). */
  function bottomMargin(base = 16): number {
    // `.wd-pane-status` ≈ 22px + border; keep a small gap above it.
    return toValue(opts.dualPane) ? base + 28 : base;
  }

  /** Left inset so mini doesn't sit on the server-health stack (bottom-left). */
  function leftMarginForSlot(slot: MiniSlot, base = 16): number {
    if (slot === 'bl' && toValue(opts.dualPane)) return base + 44;
    return base;
  }

  function dockWidth(): number {
    if (mode.value === 'mini') return MINI_W;
    if (mode.value === 'expanded') {
      return Math.min(expandedW.value, window.innerWidth - 24);
    }
    return Math.min(panelW.value, window.innerWidth - 24);
  }

  function dockHeight(): number {
    if (mode.value === 'mini') return MINI_H;
    return mode.value === 'expanded' ? expandedH.value : panelH.value;
  }

  const boxStyle = computed(() => ({
    left: `${left.value}px`,
    top: `${top.value}px`,
    width: `${dockWidth()}px`,
    height: `${dockHeight()}px`,
  }));

  function placeExpanded() {
    const w = dockWidth();
    left.value = Math.max(12, (window.innerWidth - w) / 2);
    top.value = Math.max(12, (window.innerHeight - expandedH.value) / 2);
    positioned.value = true;
  }

  function placePanelAtSlot(slot: MiniSlot = miniSlot.value) {
    const margin = 16;
    const bottom = bottomMargin(margin);
    const w = dockWidth();
    const h = panelH.value;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (slot === 'bl') left.value = leftMarginForSlot('bl', margin);
    else if (slot === 'bc') left.value = Math.max(margin, (vw - w) / 2);
    else left.value = Math.max(margin, vw - w - margin);
    top.value = Math.max(margin, vh - h - bottom);
    positioned.value = true;
  }

  function clampPos() {
    const margin = 8;
    const bottom = Math.max(margin, bottomMargin(16) - 8);
    const w = dockWidth();
    const h = dockHeight();
    left.value = Math.min(Math.max(margin, left.value), window.innerWidth - w - margin);
    top.value = Math.min(Math.max(margin, top.value), window.innerHeight - h - bottom);
  }

  function clampSize(
    w: number,
    h: number,
    sizeOpts: { anchorRight?: number } = {},
  ): { w: number; h: number; left?: number } {
    const margin = 8;
    const minW = mode.value === 'expanded' ? EXPANDED_W_MIN : PANEL_W_MIN;
    const modeMaxW = mode.value === 'expanded' ? EXPANDED_W_MAX : PANEL_W_MAX;
    const maxH = Math.max(
      PANEL_H_MIN,
      Math.min(PANEL_H_MAX, window.innerHeight - top.value - margin),
    );
    if (sizeOpts.anchorRight != null) {
      const maxW = Math.max(minW, Math.min(modeMaxW, sizeOpts.anchorRight - margin));
      const nextW = Math.min(maxW, Math.max(minW, w));
      return {
        w: nextW,
        h: Math.min(maxH, Math.max(PANEL_H_MIN, h)),
        left: sizeOpts.anchorRight - nextW,
      };
    }
    const maxW = Math.max(
      minW,
      Math.min(modeMaxW, window.innerWidth - left.value - margin),
    );
    return {
      w: Math.min(maxW, Math.max(minW, w)),
      h: Math.min(maxH, Math.max(PANEL_H_MIN, h)),
    };
  }

  function applySize(w: number, h: number, sizeOpts: { anchorRight?: number } = {}) {
    const next = clampSize(w, h, sizeOpts);
    if (next.left != null) left.value = next.left;
    if (mode.value === 'expanded') {
      expandedW.value = next.w;
      expandedH.value = next.h;
    } else {
      panelW.value = next.w;
      panelH.value = next.h;
    }
  }

  function snapMini() {
    const margin = 16;
    const bottom = bottomMargin(margin);
    const w = MINI_W;
    const h = MINI_H;
    const cx = left.value + w / 2;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dual = !!toValue(opts.dualPane);
    const bl: { slot: MiniSlot; left: number; top: number } = {
      slot: 'bl',
      left: leftMarginForSlot('bl', margin),
      top: vh - h - bottom,
    };
    const br: { slot: MiniSlot; left: number; top: number } = {
      slot: 'br',
      left: vw - w - margin,
      top: vh - h - bottom,
    };
    // Dual-pane: park BR by default (away from mid gutter, health, left status).
    // Only snap BL if the user dragged clearly into the left third.
    if (dual) {
      const spot = cx < vw * 0.34 ? bl : br;
      miniSlot.value = spot.slot;
      left.value = spot.left;
      top.value = spot.top;
      positioned.value = true;
      return;
    }
    const spots: { slot: MiniSlot; left: number; top: number }[] = [
      bl,
      br,
      {
        slot: 'bc',
        left: Math.max(margin, (vw - w) / 2),
        top: vh - h - bottom,
      },
    ];
    let best = br;
    let bestDist = Infinity;
    for (const spot of spots) {
      const dx = cx - (spot.left + w / 2);
      const distance = dx * dx;
      if (distance < bestDist) {
        bestDist = distance;
        best = spot;
      }
    }
    miniSlot.value = best.slot;
    left.value = best.left;
    top.value = best.top;
    positioned.value = true;
  }

  function setMode(next: TransferDockMode, modeOpts: { pinned?: boolean } = {}) {
    const prev = mode.value;
    mode.value = next;
    dragged.value = false;
    if (next === 'expanded') {
      if (modeOpts.pinned) userPinnedExpanded.value = true;
      placeExpanded();
      return;
    }
    if (next === 'mini') {
      userPinnedExpanded.value = false;
      snapMini();
      return;
    }
    if (modeOpts.pinned === false) userPinnedExpanded.value = false;
    if (prev === 'mini') placePanelAtSlot(miniSlot.value);
    else if (prev === 'expanded' || !positioned.value) placePanelAtSlot('br');
    else clampPos();
  }

  function onHeaderPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a, input')) return;
    dragged.value = false;
    interacting.value = true;
    dragMove = { ox: e.clientX, oy: e.clientY, sl: left.value, st: top.value };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function onMiniPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragged.value = false;
    interacting.value = true;
    dragMove = { ox: e.clientX, oy: e.clientY, sl: left.value, st: top.value };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onMiniPointerUp);
  }

  function onMiniPointerUp() {
    const wasDrag = dragged.value;
    dragMove = null;
    interacting.value = false;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onMiniPointerUp);
    if (!wasDrag) setMode('panel');
    else snapMini();
  }

  function onResizePointerDown(
    e: PointerEvent,
    edges: { left?: boolean; bottom?: boolean },
  ) {
    if (e.button !== 0 || mode.value === 'mini') return;
    e.preventDefault();
    e.stopPropagation();
    interacting.value = true;
    const sw = dockWidth();
    dragResize = {
      ox: e.clientX,
      oy: e.clientY,
      sw,
      sh: dockHeight(),
      right: left.value + sw,
      edges,
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function onPointerMove(e: PointerEvent) {
    if (dragResize) {
      const { ox, oy, sw, sh, right, edges } = dragResize;
      const nextW = edges.left ? sw - (e.clientX - ox) : sw;
      const nextH = edges.bottom ? sh + (e.clientY - oy) : sh;
      applySize(nextW, nextH, edges.left ? { anchorRight: right } : undefined);
      return;
    }
    if (dragMove) {
      const dx = e.clientX - dragMove.ox;
      const dy = e.clientY - dragMove.oy;
      if (dx * dx + dy * dy > 25) dragged.value = true;
      left.value = dragMove.sl + dx;
      top.value = dragMove.st + dy;
      if (mode.value !== 'mini') clampPos();
    }
  }

  function onPointerUp() {
    dragMove = null;
    dragResize = null;
    interacting.value = false;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    clampPos();
  }

  watch(
    () => toValue(opts.osDropHover),
    (hover) => {
      if (hover) {
        userPinnedExpanded.value = false;
        opts.filter.value = 'active';
        setMode('expanded');
      } else if (mode.value === 'expanded' && !userPinnedExpanded.value) {
        setMode('panel');
      }
    },
  );

  watch(
    () => toValue(opts.expandRequest),
    (tick, prev) => {
      if (!tick || tick === prev) return;
      userPinnedExpanded.value = false;
      opts.filter.value = 'active';
      setMode('expanded');
    },
  );

  watch(
    () => toValue(opts.hasActive),
    (active, wasActive) => {
      if (toValue(opts.osDropHover)) {
        opts.filter.value = 'active';
        return;
      }
      if (active) {
        opts.filter.value = 'active';
        if (!wasActive && mode.value === 'expanded' && !userPinnedExpanded.value) {
          setMode('panel');
        }
      } else if (toValue(opts.hasFinished)) {
        opts.filter.value = 'finished';
      }
    },
  );

  watch(
    () => toValue(opts.visible),
    (visible) => {
      if (!visible) {
        userPinnedExpanded.value = false;
        return;
      }
      if (toValue(opts.osDropHover)) {
        opts.filter.value = 'active';
        setMode('expanded');
        return;
      }
      if (toValue(opts.expandRequest) > 0 && mode.value === 'expanded') {
        opts.filter.value = 'active';
        return;
      }
      if (mode.value === 'expanded' && !userPinnedExpanded.value) setMode('panel');
      else if (!positioned.value) setMode('panel');
    },
  );

  watch(
    () => !!toValue(opts.dualPane),
    () => {
      if (!toValue(opts.visible)) return;
      if (mode.value === 'mini') snapMini();
      else if (mode.value === 'panel') placePanelAtSlot(miniSlot.value);
      else clampPos();
    },
  );

  onUnmounted(() => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointerup', onMiniPointerUp);
  });

  return {
    mode,
    boxStyle,
    interacting,
    setMode,
    onHeaderPointerDown,
    onMiniPointerDown,
    onResizePointerDown,
  };
}
