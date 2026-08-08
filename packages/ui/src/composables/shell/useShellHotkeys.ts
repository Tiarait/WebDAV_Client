import { onMounted, onUnmounted, type Ref } from 'vue';
import type { DavResource } from '@webdav-client/core';
import type { useArchiveBrowser } from '../useArchiveBrowser.js';
import type { useClipboard } from '../useClipboard.js';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { usePreview } from '../usePreview.js';
import type { useSearch } from '../useSearch.js';
import type { useSelection } from '../useSelection.js';
import type { ItemsSource, RelocateState } from './useFileActions.js';

export interface HotkeyFocusCtx {
  selection: ReturnType<typeof useSelection>;
  items: ItemsSource;
  serverId: string | null;
  onSelDelete: () => void | Promise<void>;
  refresh: () => void | Promise<void>;
  /** Clear the other pane before Select All (dual-pane exclusive selection). */
  beforeSelect?: () => void;
}

export interface ShellHotkeysDeps {
  preview: ReturnType<typeof usePreview>;
  overlay: Ref<'none' | 'settings'>;
  dav: ReturnType<typeof useDavSession>;
  archive: ReturnType<typeof useArchiveBrowser>;
  dialogs: ReturnType<typeof useDialogs>;
  relocate: Ref<RelocateState>;
  search: ReturnType<typeof useSearch>;
  selection: ReturnType<typeof useSelection>;
  listingItems: ItemsSource;
  clipboard: ReturnType<typeof useClipboard>;
  stageCopyItems: (list: DavResource[], serverId?: string | null) => void;
  stageCutItems: (list: DavResource[], serverId?: string | null) => void;
  onPaste: () => void | Promise<void>;
  onSelDelete: () => void | Promise<void>;
  closeOverlay: () => void;
  /** Navigate one level up (parent folder / archive). */
  goUp: () => void;
  goHome: () => void;
  /** Folder history Back / Forward (Alt+← / Alt+→). */
  goBack?: () => void;
  goForward?: () => void;
  /** Focused dual-pane selection / refresh context. */
  getFocusCtx?: () => HotkeyFocusCtx;
}

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
  return !!el.closest('.cm-editor, .cm-content');
}

/** Registers the global keyboard shortcuts for the browser shell (mounted/unmounted). */
export function bindShellHotkeys(deps: ShellHotkeysDeps) {
  const {
    preview,
    overlay,
    dav,
    archive,
    dialogs,
    relocate,
    search,
    clipboard,
    stageCopyItems,
    stageCutItems,
    onPaste,
    closeOverlay,
    goUp,
    goHome,
  } = deps;
  const goBack = deps.goBack;
  const goForward = deps.goForward;

  function focusCtx(): HotkeyFocusCtx {
    return (
      deps.getFocusCtx?.() ?? {
        selection: deps.selection,
        items: deps.listingItems,
        serverId: null,
        onSelDelete: deps.onSelDelete,
        refresh: () => dav.reload(),
      }
    );
  }

  function onKey(e: KeyboardEvent) {
    if (isTypingTarget(e.target)) return;

    if (e.key === 'Escape' && preview.open.value) {
      preview.close();
      return;
    }

    if (e.key === 'Escape' && overlay.value !== 'none') {
      closeOverlay();
      return;
    }

    if (e.key === 'Escape' && archive.open.value) {
      archive.close();
      return;
    }

    if (!dav.session.value) return;
    if (dialogs.promptOpen.value || dialogs.confirmOpen.value || relocate.value.open)
      return;

    const ctx = focusCtx();

    if (e.key === 'Escape') {
      if (search.active.value) {
        search.exit();
        return;
      }
      ctx.selection.clear();
      return;
    }

    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.shiftKey || e.altKey)) return;

    if (e.key === 'F5' || (mod && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      void ctx.refresh();
      return;
    }

    if (e.key === 'Home' && !mod && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      goHome();
      return;
    }

    if (
      e.altKey &&
      !mod &&
      !e.shiftKey &&
      (e.key === 'ArrowLeft' || e.key === 'Left')
    ) {
      e.preventDefault();
      goBack?.();
      return;
    }
    if (
      e.altKey &&
      !mod &&
      !e.shiftKey &&
      (e.key === 'ArrowRight' || e.key === 'Right')
    ) {
      e.preventDefault();
      goForward?.();
      return;
    }

    if (
      e.key === 'Backspace' &&
      !mod &&
      !e.altKey &&
      !ctx.selection.active.value
    ) {
      e.preventDefault();
      goUp();
      return;
    }

    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      const items = ctx.items.value;
      if (items.length > 0 && ctx.selection.count.value === items.length) {
        ctx.selection.clear();
      } else {
        ctx.beforeSelect?.();
        ctx.selection.selectAll(items);
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 'c') {
      const list = ctx.selection.selectedItems(ctx.items.value);
      if (!list.length) return;
      e.preventDefault();
      stageCopyItems(list, ctx.serverId);
      return;
    }
    if (mod && e.key.toLowerCase() === 'x') {
      const list = ctx.selection.selectedItems(ctx.items.value);
      if (!list.length) return;
      e.preventDefault();
      stageCutItems(list, ctx.serverId);
      return;
    }
    if (mod && e.key.toLowerCase() === 'v') {
      if (!clipboard.hasClipboard.value) return;
      e.preventDefault();
      void onPaste();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.selection.active.value) {
      e.preventDefault();
      void ctx.onSelDelete();
    }
  }

  onMounted(() => window.addEventListener('keydown', onKey));
  onUnmounted(() => window.removeEventListener('keydown', onKey));
}
