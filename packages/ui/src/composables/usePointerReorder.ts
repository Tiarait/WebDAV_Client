import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';

export interface PointerReorderOptions {
  /** List element that contains the reorderable rows. */
  listRef: Ref<HTMLElement | null>;
  /** CSS selector for a row inside the list. */
  rowSelector: string;
  /** Attribute on the row that holds the stable id. */
  idAttr: string;
  /** Drag handle selector (must be inside the row). */
  handleSelector: string;
  /** Called with the new id order after a successful drop. */
  onReorder: (orderedIds: string[]) => void;
  /** Extra class on the list while dragging (default: sd-servers-dragging). */
  draggingClass?: string;
  /** Class on the floating row (default: sd-server-floating). */
  floatingClass?: string;
  /** Class for the placeholder gap (default: sd-server-placeholder). */
  placeholderClass?: string;
}

/** Ghost sits just to the right / slightly below the cursor tip. */
const FLOAT_GAP_X = 6;
const FLOAT_GAP_Y = 4;

/**
 * Pointer-based list reorder (mouse + touch) via a grip handle —
 * port of pred `wireServerDragReorder`.
 *
 * Floating row is reparented to `document.body` so `position: fixed` is
 * viewport-relative (sidebar uses `transform`, which otherwise breaks fixed).
 */
export function usePointerReorder(opts: PointerReorderOptions) {
  let cleanup: (() => void) | null = null;

  function wire(list: HTMLElement) {
    cleanup?.();
    cleanup = null;

    const draggingClass = opts.draggingClass ?? 'sd-servers-dragging';
    const floatingClass = opts.floatingClass ?? 'sd-server-floating';
    const placeholderClass = opts.placeholderClass ?? 'sd-server-placeholder';

    let dragId: string | null = null;
    let dragEl: HTMLElement | null = null;
    let placeholder: HTMLElement | null = null;
    let startY = 0;
    let pointerId: number | null = null;
    let rowWidth = 0;
    let restoreParent: Node | null = null;
    let restoreNext: ChildNode | null = null;

    const rows = () =>
      [...list.querySelectorAll<HTMLElement>(opts.rowSelector)];

    const placeFloating = (clientX: number, clientY: number) => {
      if (!dragEl) return;
      dragEl.style.left = `${clientX + FLOAT_GAP_X}px`;
      dragEl.style.top = `${clientY + FLOAT_GAP_Y}px`;
    };

    const clearDrag = () => {
      if (dragEl && restoreParent) {
        restoreParent.insertBefore(dragEl, restoreNext);
      }
      if (dragEl) {
        dragEl.classList.remove(floatingClass);
        dragEl.style.width = '';
        dragEl.style.left = '';
        dragEl.style.top = '';
      }
      dragId = null;
      dragEl = null;
      pointerId = null;
      restoreParent = null;
      restoreNext = null;
      placeholder?.remove();
      placeholder = null;
      list.classList.remove(draggingClass);
      rows().forEach((r) => r.classList.remove(floatingClass));
    };

    const movePlaceholder = (clientY: number) => {
      if (!placeholder) return;
      const items = rows().filter((r) => r !== dragEl);
      let inserted = false;
      for (const row of items) {
        const rect = row.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        if (clientY < mid) {
          list.insertBefore(placeholder, row);
          inserted = true;
          break;
        }
      }
      if (!inserted) list.appendChild(placeholder);
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const handle = target?.closest?.(opts.handleSelector) as HTMLElement | null;
      if (!handle || !list.contains(handle) || e.button !== 0) return;
      const row = handle.closest(opts.rowSelector) as HTMLElement | null;
      if (!row || !list.contains(row)) return;
      const id = row.getAttribute(opts.idAttr);
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      dragId = id;
      dragEl = row;
      const rect = row.getBoundingClientRect();
      startY = e.clientY;
      rowWidth = rect.width;
      pointerId = e.pointerId;
      handle.setPointerCapture?.(pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (pointerId !== e.pointerId || !dragEl || !dragId) return;
      const dy = Math.abs(e.clientY - startY);
      if (!placeholder && dy < 6) return;

      if (!placeholder) {
        list.classList.add(draggingClass);
        restoreParent = dragEl.parentNode;
        restoreNext = dragEl.nextSibling;
        placeholder = document.createElement('li');
        placeholder.className = placeholderClass;
        placeholder.setAttribute('aria-hidden', 'true');
        list.insertBefore(placeholder, restoreNext);
        dragEl.classList.add(floatingClass);
        dragEl.style.width = `${rowWidth}px`;
        document.body.appendChild(dragEl);
      }

      placeFloating(e.clientX, e.clientY);
      movePlaceholder(e.clientY);
    };

    const finishDrag = (e: PointerEvent) => {
      if (pointerId !== e.pointerId || !dragEl || !dragId) return;
      const handle = dragEl.querySelector(opts.handleSelector) as HTMLElement | null;
      handle?.releasePointerCapture?.(pointerId);

      if (placeholder) {
        // Put the row back into the list where the placeholder sits.
        list.insertBefore(dragEl, placeholder);
        restoreParent = null;
        restoreNext = null;
        dragEl.classList.remove(floatingClass);
        dragEl.style.width = '';
        dragEl.style.left = '';
        dragEl.style.top = '';
        placeholder.remove();
        placeholder = null;

        const ordered = rows()
          .map((r) => r.getAttribute(opts.idAttr))
          .filter((id): id is string => !!id);
        opts.onReorder(ordered);
      }
      clearDrag();
    };

    list.addEventListener('pointerdown', onPointerDown);
    list.addEventListener('pointermove', onPointerMove);
    list.addEventListener('pointerup', finishDrag);
    list.addEventListener('pointercancel', finishDrag);

    cleanup = () => {
      clearDrag();
      list.removeEventListener('pointerdown', onPointerDown);
      list.removeEventListener('pointermove', onPointerMove);
      list.removeEventListener('pointerup', finishDrag);
      list.removeEventListener('pointercancel', finishDrag);
    };
  }

  onMounted(() => {
    watch(
      opts.listRef,
      (el) => {
        if (el) wire(el);
        else {
          cleanup?.();
          cleanup = null;
        }
      },
      { immediate: true },
    );
  });

  onBeforeUnmount(() => {
    cleanup?.();
    cleanup = null;
  });
}
