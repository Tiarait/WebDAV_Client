import { onUnmounted, ref } from 'vue';
import type { DavResource } from '@webdav-client/core';
import { listingGesturesSuppressed } from '../browser/dismissOutside.js';
import { listingDesktopGesturesOk } from '../browser/pointerEnv.js';

const THRESHOLD = 4;

/**
 * Pred marquee: drag empty area → live-select intersecting rows/cards while dragging.
 */
export function useMarquee(opts: {
  getItems: () => DavResource[];
  selectMany: (items: DavResource[], mode?: 'replace' | 'add') => void;
  clear: () => void;
  /** Limit hit-testing to a pane root (dual pane). */
  getRoot?: () => Element | null;
}) {
  const rect = ref<{ left: number; top: number; width: number; height: number } | null>(
    null,
  );
  let startX = 0;
  let startY = 0;
  let active = false;
  let additive = false;
  let clearedForDrag = false;
  let baseKeys: Set<string> | null = null;

  function hitTest(box: { left: number; top: number; width: number; height: number }) {
    const root = opts.getRoot?.() ?? document;
    const hits = root.querySelectorAll<HTMLElement>(
      '.file-row:not(.back-row), .file-card:not(.back-row)',
    );
    const selected: DavResource[] = [];
    const items = opts.getItems();
    for (const el of hits) {
      const r = el.getBoundingClientRect();
      const overlap = !(
        r.right < box.left ||
        r.left > box.left + box.width ||
        r.bottom < box.top ||
        r.top > box.top + box.height
      );
      if (!overlap) continue;
      const uri = el.getAttribute('data-uri');
      if (!uri) continue;
      const item = items.find((i) => i.href === uri || i.path === uri);
      if (item) selected.push(item);
    }
    return selected;
  }

  function applyLive(box: { left: number; top: number; width: number; height: number }) {
    const hits = hitTest(box);
    if (additive && baseKeys) {
      const merged = opts.getItems().filter(
        (i) => baseKeys!.has(i.path) || hits.some((h) => h.path === i.path),
      );
      opts.selectMany(merged, 'replace');
    } else {
      opts.selectMany(hits, 'replace');
    }
  }

  function onMove(e: PointerEvent) {
    if (!active) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!rect.value && Math.hypot(dx, dy) < THRESHOLD) return;
    if (!rect.value) {
      if (!additive && !clearedForDrag) {
        opts.clear();
        clearedForDrag = true;
      }
      document.body.classList.add('wd-selection-drag');
    }
    const left = Math.min(startX, e.clientX);
    const top = Math.min(startY, e.clientY);
    const width = Math.abs(dx);
    const height = Math.abs(dy);
    const box = { left, top, width, height };
    rect.value = box;
    applyLive(box);
  }

  function finish() {
    if (!active) return;
    active = false;
    document.body.classList.remove('wd-selection-drag');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finish);
    const box = rect.value;
    rect.value = null;
    baseKeys = null;

    // Click on empty area (no drag past threshold) → clear selection
    if (!box || box.width < THRESHOLD || box.height < THRESHOLD) {
      if (!additive && !listingGesturesSuppressed()) opts.clear();
    }
    // else selection already applied live during drag
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    if (listingGesturesSuppressed()) return;
    // Inline/context menus set body.menu — don't clear selection when dismissing them.
    if (document.body.classList.contains('menu')) return;
    const t = e.target as HTMLElement;
    if (
      t.closest(
        '.file-row, .file-card, .item-menu, .inline-menu, .wd-toolbar, a, button, input, textarea, select, [contenteditable="true"], .connect-slot, .wd-dialog, .connect-dialog-card',
      )
    ) {
      return;
    }
    if (!t.closest('.table-wrap, .wd-content')) return;
    // Touch / coarse: no marquee (scroll). Still clear selection on a light tap.
    if (!listingDesktopGesturesOk(e)) {
      const sx = e.clientX;
      const sy = e.clientY;
      const onUp = (up: PointerEvent) => {
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (Math.hypot(up.clientX - sx, up.clientY - sy) >= THRESHOLD) return;
        if (!listingGesturesSuppressed()) opts.clear();
      };
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      return;
    }
    active = true;
    additive = e.metaKey || e.ctrlKey;
    clearedForDrag = false;
    baseKeys = null;
    if (additive) {
      baseKeys = new Set();
      document
        .querySelectorAll<HTMLElement>('.file-row.selected, .file-card.selected')
        .forEach((el) => {
          const uri = el.getAttribute('data-uri');
          if (!uri) return;
          const item = opts.getItems().find((i) => i.href === uri || i.path === uri);
          if (item) baseKeys!.add(item.path);
        });
    }
    startX = e.clientX;
    startY = e.clientY;
    rect.value = null;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
  }

  onUnmounted(() => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finish);
    document.body.classList.remove('wd-selection-drag');
  });

  return { rect, onPointerDown };
}
