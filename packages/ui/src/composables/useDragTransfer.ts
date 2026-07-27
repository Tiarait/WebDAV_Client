import { onUnmounted, ref, shallowRef } from 'vue';
import type { DavResource } from '@webdav-client/core';
import { listingDesktopGesturesOk } from '../browser/pointerEnv.js';
import { osDragOutBlockedReason } from '../dav/osDragOut.js';
import { t } from '../i18n/index.js';

export type TransferMode = 'move' | 'copy';

export interface DropTargetInfo {
  path: string;
  name: string;
  isBack?: boolean;
  rect: DOMRect;
  isTree?: boolean;
  serverId?: string | null;
}

export interface DragDropMeta {
  srcServerId: string | null;
  destServerId: string | null;
}

const DRAG_THRESHOLD_PX = 6;

function ensureDir(path: string): string {
  if (!path || path === '/') return '/';
  return path.endsWith('/') ? path : `${path}/`;
}

function norm(path: string): string {
  return path.replace(/\/+$/, '') || '';
}

/** Parent directory of a file or folder path (trailing slash, `/` for root). */
function parentDir(path: string): string {
  const clean = path.replace(/\/+$/, '') || '';
  const i = clean.lastIndexOf('/');
  if (i <= 0) return '/';
  return ensureDir(clean.slice(0, i + 1));
}

function serverOf(el: Element | null): string | null {
  const pane = el?.closest('.wd-pane[data-pane-server]') as HTMLElement | null;
  return pane?.getAttribute('data-pane-server') || null;
}

/** Collapse absolute DAV hrefs to a path key for comparisons. */
function toPathKey(raw: string): string {
  let p = String(raw || '').trim();
  if (!p) return '';
  try {
    if (/^[a-z][a-z0-9+.-]*:/i.test(p)) {
      p = new URL(p).pathname || '/';
      try {
        p = decodeURIComponent(p);
      } catch {
        /* keep encoded */
      }
    }
  } catch {
    /* keep as-is */
  }
  if (!p.startsWith('/')) p = `/${p}`;
  return norm(ensureDir(p));
}

/** Returns error message if drop is invalid, else null. */
export function dropBlockedReason(
  entries: DavResource[],
  destPath: string,
  opts?: { sameServer?: boolean; mode?: 'move' | 'copy' },
): string | null {
  const sameServer = opts?.sameServer !== false;
  if (!sameServer) return null;
  const mode = opts?.mode ?? 'move';
  const destKey = toPathKey(destPath);
  for (const entry of entries) {
    const entryPath = entry.path || entry.href;
    // Already in dest (drop onto current pane / same folder) — block move only.
    // Same-folder copy is allowed (duplicate / conflict rename on the server).
    if (toPathKey(parentDir(entryPath)) === destKey) {
      if (mode === 'copy') continue;
      return t('Cannot move to the same location');
    }
    if (entry.isDir) {
      const srcKey = toPathKey(entryPath);
      // Dropping a folder onto itself or into a descendant.
      if (destKey === srcKey) {
        return t('Cannot move a folder into itself or its subfolder');
      }
      if (srcKey && srcKey !== '/') {
        const srcPrefix = `${srcKey}/`;
        const destPrefix = destKey ? `${destKey}/` : '/';
        if (destPrefix.startsWith(srcPrefix)) {
          return t('Cannot move a folder into itself or its subfolder');
        }
      }
    }
  }
  return null;
}

/**
 * In-app item drag via pointer events (not HTML5).
 * Required on desktop when Tauri `dragDropEnabled: true` (native OS paths) —
 * HTML5 DnD is mutually exclusive with Tauri file-drop.
 */
export function useDragTransfer(options: {
  collectEntries: (item: DavResource, sourceEl: HTMLElement) => DavResource[];
  /** Server id for the pane that owns the drag source element. */
  resolveSourceServer?: (sourceEl: HTMLElement) => string | null;
  onDrop: (
    entries: DavResource[],
    destPath: string,
    mode: TransferMode,
    meta: DragDropMeta,
  ) => void | Promise<void>;
  onBlocked?: (reason: string) => void;
  osDragOut?: {
    prepare: (
      entries: DavResource[],
      signal: AbortSignal,
    ) => Promise<{ name: string; data: Blob | ArrayBuffer | Uint8Array }[] | null>;
    start: (
      files: { name: string; data: Blob | ArrayBuffer | Uint8Array }[],
    ) => Promise<void>;
    onError?: (message: string) => void;
  };
}) {
  const active = ref(false);
  const entries = shallowRef<DavResource[]>([]);
  const pointer = ref({ x: 0, y: 0 });
  const dropTarget = shallowRef<DropTargetInfo | null>(null);
  const dropInvalid = ref(false);
  let sourceServerId: string | null = null;

  let osAbort: AbortController | null = null;
  let osStarted = false;
  let sourceEl: HTMLElement | null = null;
  let startX = 0;
  let startY = 0;
  let pendingItem: DavResource | null = null;
  let pointerId: number | null = null;
  let copyMods = false;

  function clearHighlight() {
    dropTarget.value = null;
    dropInvalid.value = false;
  }

  function endDrag() {
    active.value = false;
    entries.value = [];
    sourceServerId = null;
    clearHighlight();
    osAbort?.abort();
    osAbort = null;
    osStarted = false;
    pendingItem = null;
    pointerId = null;
    sourceEl = null;
    document.body.classList.remove('wd-file-drag');
    document.querySelectorAll('.wd-drag-source').forEach((el) => {
      el.classList.remove('wd-drag-source');
    });
    document
      .querySelectorAll(
        '.wd-drop-zone-ready, .wd-drop-zone-blocked, .wd-drop-target, .wd-drop-invalid, .wd-drop-active',
      )
      .forEach((el) => {
        el.classList.remove(
          'wd-drop-zone-ready',
          'wd-drop-zone-blocked',
          'wd-drop-target',
          'wd-drop-invalid',
          'wd-drop-active',
        );
      });
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
  }

  function blockedFor(list: DavResource[], destPath: string, destServerId: string | null) {
    const sameServer =
      !sourceServerId || !destServerId || sourceServerId === destServerId;
    return dropBlockedReason(list, destPath, { sameServer });
  }

  function paintZones(list: DavResource[]) {
    const sameLoc = t('Cannot move to the same location');
    document
      .querySelectorAll('.list-container .file-row.dir, .list-container .file-card.dir')
      .forEach((el) => {
        const uri = el.getAttribute('data-uri');
        if (!uri) return;
        const blocked = blockedFor(list, uri, serverOf(el));
        if (!blocked) el.classList.add('wd-drop-zone-ready');
        else if (blocked !== sameLoc) el.classList.add('wd-drop-zone-blocked');
      });
    document.querySelectorAll('.wd-pane[data-pane-path]').forEach((el) => {
      // Tag-browse pane has no real folder path — surface drops are disabled.
      if (el.hasAttribute('data-tag-browse')) return;
      const uri = el.getAttribute('data-pane-path');
      if (!uri) return;
      const blocked = blockedFor(list, uri, serverOf(el));
      if (!blocked) el.classList.add('wd-drop-zone-ready');
      else if (blocked !== sameLoc) el.classList.add('wd-drop-zone-blocked');
    });
    document.querySelectorAll('.wd-tree-item-btn[data-folder-uri]').forEach((btn) => {
      const uri = btn.getAttribute('data-folder-uri');
      const label = btn.querySelector('.wd-tree-item-label');
      if (!uri || !label) return;
      const blocked = blockedFor(list, uri, sourceServerId);
      if (!blocked) label.classList.add('wd-drop-zone-ready');
      else if (blocked !== sameLoc) label.classList.add('wd-drop-zone-blocked');
    });
  }

  function resolveTarget(el: Element | null): DropTargetInfo | null {
    if (!el) return null;
    // Real folders first — including rows inside tag-browse listing.
    const card = el.closest('.file-row.dir, .file-card.dir') as HTMLElement | null;
    if (card) {
      const path = card.getAttribute('data-uri');
      if (!path) return null;
      const isBack = card.classList.contains('back-row');
      const nameEl =
        card.querySelector('.center .title a') || card.querySelector('.name');
      return {
        path,
        name: isBack
          ? t('Back')
          : nameEl?.textContent?.trim() || t('Folder'),
        isBack,
        rect: card.getBoundingClientRect(),
        serverId: serverOf(card),
      };
    }
    // Tag filter chrome / empty tag-browse surface — not a folder.
    if (
      el.closest(
        '[data-tag-browse], .sd-nav-tags, .sd-tag-filter-item',
      )
    ) {
      return null;
    }
    const treeBtn = el.closest(
      '.wd-tree-item-btn[data-folder-uri]',
    ) as HTMLElement | null;
    if (treeBtn) {
      const path = treeBtn.getAttribute('data-folder-uri');
      if (!path) return null;
      const label =
        (treeBtn.querySelector('.wd-tree-item-label') as HTMLElement | null) ||
        treeBtn;
      const name =
        treeBtn.querySelector('.wd-tree-item-name')?.textContent?.trim() ||
        t('Folder');
      return {
        path,
        name,
        isTree: true,
        rect: label.getBoundingClientRect(),
        serverId: sourceServerId,
      };
    }
    const pane = el.closest('.wd-pane[data-pane-path]') as HTMLElement | null;
    if (pane) {
      const path = pane.getAttribute('data-pane-path');
      if (!path) return null;
      return {
        path,
        name: t('Folder'),
        rect: pane.getBoundingClientRect(),
        serverId: serverOf(pane),
      };
    }
    return null;
  }

  function updateHover(clientX: number, clientY: number) {
    pointer.value = { x: clientX, y: clientY };
    const el = document.elementFromPoint(clientX, clientY);
    const target = resolveTarget(el);
    if (!target) {
      clearHighlight();
      return;
    }
    const blocked = blockedFor(entries.value, target.path, target.serverId ?? null);
    // Same folder as source — not a target (no ring / hint).
    if (blocked === t('Cannot move to the same location')) {
      clearHighlight();
      return;
    }
    // Into-self / subfolder — keep target, show red invalid chrome.
    dropInvalid.value = !!blocked;
    dropTarget.value = target;
  }

  async function tryOsDragOut() {
    if (!options.osDragOut || osStarted || !active.value) return;
    osStarted = true;
    const list = entries.value.slice();
    osAbort?.abort();
    osAbort = new AbortController();
    const signal = osAbort.signal;
    try {
      const files = await options.osDragOut.prepare(list, signal);
      if (!active.value || signal.aborted) return;
      if (!files?.length) {
        const reason = osDragOutBlockedReason(list);
        if (reason) options.osDragOut.onError?.(reason);
        return;
      }
      await options.osDragOut.start(files);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : String(err);
      options.osDragOut.onError?.(msg);
    } finally {
      endDrag();
    }
  }

  function beginDrag(item: DavResource, el: HTMLElement, x: number, y: number) {
    const list = options.collectEntries(item, el);
    if (!list.length) return;
    entries.value = list;
    sourceServerId =
      options.resolveSourceServer?.(el) ?? serverOf(el) ?? null;
    active.value = true;
    pointer.value = { x, y };
    osStarted = false;
    sourceEl = el;
    const paths = new Set(list.map((e) => e.path));
    document
      .querySelectorAll<HTMLElement>('.list-container .file-row, .list-container .file-card')
      .forEach((node) => {
        const uri = node.getAttribute('data-uri');
        if (!uri) return;
        const match = list.some(
          (e) => e.path === uri || e.href === uri || paths.has(uri),
        );
        if (match) node.classList.add('wd-drag-source');
      });
    if (!el.classList.contains('wd-drag-source')) {
      el.classList.add('wd-drag-source');
    }
    document.body.classList.add('wd-file-drag');
    paintZones(list);
  }

  function onPointerMove(e: PointerEvent) {
    if (pointerId != null && e.pointerId !== pointerId) return;
    copyMods = e.altKey || e.ctrlKey || e.metaKey;

    if (!active.value && pendingItem && sourceEl) {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return;
      // Cancel native <a> drag once our gesture takes over (S/XL real link boxes).
      e.preventDefault();
      beginDrag(pendingItem, sourceEl, e.clientX, e.clientY);
      pendingItem = null;
    }

    if (!active.value) return;
    updateHover(e.clientX, e.clientY);

    // Pointer left the window → optional OS drag-out.
    if (
      e.clientX < 0 ||
      e.clientY < 0 ||
      e.clientX > window.innerWidth ||
      e.clientY > window.innerHeight
    ) {
      void tryOsDragOut();
    }
  }

  /** After a real drag, the browser still fires `click` — swallow it so preview/open don't run. */
  function suppressNextClick() {
    const swallow = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      window.removeEventListener('click', swallow, true);
    };
    window.addEventListener('click', swallow, true);
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 50);
  }

  async function onPointerUp(e: PointerEvent) {
    if (pointerId != null && e.pointerId !== pointerId) return;
    copyMods = e.altKey || e.ctrlKey || e.metaKey;

    if (!active.value) {
      endDrag();
      return;
    }

    const list = entries.value.slice();
    const target = dropTarget.value;
    const mode: TransferMode = copyMods ? 'copy' : 'move';
    const srcId = sourceServerId;
    endDrag();
    suppressNextClick();

    if (!target) return;
    const destId = target.serverId ?? null;
    const blocked = dropBlockedReason(list, target.path, {
      sameServer: !srcId || !destId || srcId === destId,
    });
    if (blocked) {
      // Accidental drop on the same folder — no toast, no transfer sheet.
      if (blocked !== t('Cannot move to the same location')) {
        options.onBlocked?.(blocked);
      }
      return;
    }
    await options.onDrop(list, target.path, mode, {
      srcServerId: srcId,
      destServerId: destId,
    });
  }

  function onItemPointerDown(e: PointerEvent, item: DavResource) {
    if (e.button !== 0) return;
    // Touch / coarse: keep scroll; move/copy via menus / toolbar instead.
    if (!listingDesktopGesturesOk(e)) return;
    // Allow drag from title/card links — those are the main hit area.
    // Only skip real controls (menus, buttons, form fields).
    if (
      (e.target as HTMLElement).closest(
        '.item-menu, .inline-menu, button, input, textarea, select',
      )
    ) {
      return;
    }
    const el = e.currentTarget as HTMLElement;
    pendingItem = item;
    sourceEl = el;
    startX = e.clientX;
    startY = e.clientY;
    pointerId = e.pointerId;
    copyMods = e.altKey || e.ctrlKey || e.metaKey;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  /** @deprecated HTML5 path — kept for type compat; prefer onItemPointerDown. */
  function onDragStart(_e: DragEvent, item: DavResource) {
    void item;
  }

  onUnmounted(() => {
    endDrag();
  });

  return {
    active,
    entries,
    pointer,
    dropTarget,
    dropInvalid,
    onDragStart,
    onItemPointerDown,
    endDrag,
  };
}
