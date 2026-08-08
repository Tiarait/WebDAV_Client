import { computed, ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import {
  clearEditorDraft,
  EDITOR_DRAFT_DEBOUNCE_MS,
  writeEditorDraft,
} from '../editor/editorDraft.js';
import type { AskAction } from './useDialogs.js';
import type { useToast } from './useToast.js';
import { openEditorFile } from './textEditor/openEditor.js';
import {
  compareEditorWithServer,
  resolveEditorConflict,
  saveEditorFile,
  type SaveEditorDeps,
} from './textEditor/saveEditor.js';
import {
  emptyEditorState,
  type EditorConflict,
  type TextEditorState,
} from './textEditor/types.js';

export type { EditorConflict, TextEditorState } from './textEditor/types.js';

/**
 * Text file editor — GET content, PUT with If-Match, large-file / binary guards,
 * local draft autosave for crash recovery.
 *
 * Open / save / conflict logic lives in `textEditor/*` helpers.
 */
export function useTextEditor(deps: {
  getClient: () => DavClient | null;
  /** Scopes local drafts (usually DAV base URL). */
  getBaseUrl?: () => string;
  toast: ReturnType<typeof useToast>;
  pickAction?: AskAction;
  confirm?: (
    message: string,
    opts?: { title?: string; okLabel?: string; cancelLabel?: string; icon?: string },
  ) => Promise<boolean>;
}) {
  const state = ref<TextEditorState>(emptyEditorState());
  /** Avoid O(n) string compare on every computed tick while typing. */
  const dirty = ref(false);
  const conflict = ref<EditorConflict | null>(null);
  let draftTimer: ReturnType<typeof setTimeout> | null = null;
  let loadAbort: AbortController | null = null;

  function markClean() {
    dirty.value = false;
  }

  function baseUrl(): string {
    return deps.getBaseUrl?.() || '';
  }

  function clearDraftFor(item: DavResource | null) {
    if (!item) return;
    const b = baseUrl();
    if (b) clearEditorDraft(b, item.path);
  }

  function flushDraftSoon() {
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      draftTimer = null;
      persistDraft();
    }, EDITOR_DRAFT_DEBOUNCE_MS);
  }

  function persistDraft() {
    const item = state.value.item;
    const b = baseUrl();
    if (!item || !b || !dirty.value || !state.value.open) return;
    writeEditorDraft({
      baseUrl: b,
      path: item.path,
      text: state.value.text,
      etag: state.value.etag,
      savedAt: Date.now(),
    });
  }

  function close() {
    loadAbort?.abort();
    loadAbort = null;
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    clearDraftFor(state.value.item);
    conflict.value = null;
    state.value = emptyEditorState();
    dirty.value = false;
  }

  async function open(item: DavResource) {
    await openEditorFile(
      {
        getClient: deps.getClient,
        getBaseUrl: baseUrl,
        toast: deps.toast,
        confirm: deps.confirm,
        state,
        dirty,
        getLoadAbort: () => loadAbort,
        setLoadAbort: (ac) => {
          loadAbort = ac;
        },
        close,
      },
      item,
    );
  }

  function setText(value: string) {
    const orig = state.value.original;
    state.value = { ...state.value, text: value, fromDraft: false };
    dirty.value = value.length !== orig.length || value !== orig;
    if (dirty.value) flushDraftSoon();
    else clearDraftFor(state.value.item);
  }

  function saveDeps(): SaveEditorDeps {
    return {
      getClient: deps.getClient,
      toast: deps.toast,
      pickAction: deps.pickAction,
      state,
      dirty,
      conflict,
      clearDraftFor,
      flushDraftSoon,
      markClean,
      reopen: open,
      getLoadAbort: () => loadAbort,
    };
  }

  async function save(forceOverwrite = false): Promise<boolean> {
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    return saveEditorFile(saveDeps(), forceOverwrite);
  }

  async function resolveConflict(
    choice: 'overwrite' | 'server' | 'cancel',
  ): Promise<boolean> {
    return resolveEditorConflict(saveDeps(), choice);
  }

  async function compareWithServer(): Promise<boolean> {
    return compareEditorWithServer(saveDeps());
  }

  return {
    state,
    dirty: computed(() => dirty.value),
    conflict: computed(() => conflict.value),
    open,
    close,
    setText,
    save,
    resolveConflict,
    compareWithServer,
  };
}
