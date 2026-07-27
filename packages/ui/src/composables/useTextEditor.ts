import { computed, ref } from 'vue';
import { DavError, type DavClient, type DavResource } from '@webdav-client/core';
import { formatBytes, errorMessage } from '../format.js';
import { t } from '../i18n/index.js';
import type { AskAction } from './useDialogs.js';
import type { useToast } from './useToast.js';
import {
  clearEditorDraft,
  EDITOR_DRAFT_DEBOUNCE_MS,
  readEditorDraft,
  writeEditorDraft,
} from '../editor/editorDraft.js';
import {
  approxUtf8Bytes,
  decodeTextBuffer,
  EDITOR_HARD_LIMIT,
  EDITOR_SOFT_LIMIT,
  isPerfDoc,
  looksBinary,
} from '../editor/textLimits.js';

export interface EditorConflict {
  yours: string;
  theirs: string;
  theirsEtag: string | null;
  path: string;
  name: string;
}

export interface TextEditorState {
  open: boolean;
  item: DavResource | null;
  text: string;
  original: string;
  etag: string | null;
  byteSize: number;
  loading: boolean;
  saving: boolean;
  error: string | null;
  /** Lean editor defaults (no highlight/wrap) for large buffers. */
  perfMode: boolean;
  /** Local draft was restored into the buffer. */
  fromDraft: boolean;
}

function empty(): TextEditorState {
  return {
    open: false,
    item: null,
    text: '',
    original: '',
    etag: null,
    byteSize: 0,
    loading: false,
    saving: false,
    error: null,
    perfMode: false,
    fromDraft: false,
  };
}

function contentLengthHint(res: Response, item: DavResource): number | null {
  const h = res.headers.get('Content-Length') || res.headers.get('content-length');
  if (h) {
    const n = Number(h);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  if (item.size != null && item.size >= 0) return item.size;
  return null;
}

/**
 * Text file editor — GET content, PUT with If-Match, large-file / binary guards,
 * local draft autosave for crash recovery.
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
  const state = ref<TextEditorState>(empty());
  /** Avoid O(n) string compare on every computed tick while typing. */
  const dirty = ref(false);
  const conflict = ref<EditorConflict | null>(null);
  let draftTimer: ReturnType<typeof setTimeout> | null = null;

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
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    clearDraftFor(state.value.item);
    conflict.value = null;
    state.value = empty();
    dirty.value = false;
  }

  async function fetchRemoteText(item: DavResource): Promise<{
    text: string;
    etag: string | null;
  } | null> {
    const client = deps.getClient();
    if (!client) return null;
    const res = await client.get(item.path);
    const etag =
      res.headers.get('ETag') || res.headers.get('etag') || item.etag;
    const buf = await res.arrayBuffer();
    if (looksBinary(buf)) {
      throw new Error(t('This file looks binary and cannot be edited as text'));
    }
    return { text: decodeTextBuffer(buf), etag };
  }

  async function showConflict(yours: string, item: DavResource) {
    const remote = await fetchRemoteText(item);
    if (!remote) return;
    conflict.value = {
      yours,
      theirs: remote.text,
      theirsEtag: remote.etag,
      path: item.path,
      name: item.name,
    };
  }

  async function open(item: DavResource) {
    const client = deps.getClient();
    if (!client || item.isDir) return;

    // Reject before downloading when PROPFIND already reported size.
    if (item.size != null && item.size > EDITOR_HARD_LIMIT) {
      state.value = {
        ...empty(),
        open: true,
        item,
        loading: false,
        error: t('File too large to edit (%s)', formatBytes(item.size)),
      };
      dirty.value = false;
      return;
    }

    const sameFile =
      state.value.open && state.value.item?.path === item.path;
    // Keep prior buffer while reloading the same path (412 conflict / Retry).
    state.value = {
      ...(sameFile ? state.value : empty()),
      open: true,
      item,
      loading: true,
      error: null,
      fromDraft: false,
      ...(sameFile
        ? {}
        : { text: '', original: '', etag: null, byteSize: 0, perfMode: false }),
    };
    if (!sameFile) dirty.value = false;

    try {
      const res = await client.get(item.path);
      const etag =
        res.headers.get('ETag') || res.headers.get('etag') || item.etag;

      const hinted = contentLengthHint(res, item);
      if (hinted != null && hinted > EDITOR_HARD_LIMIT) {
        try {
          await res.body?.cancel();
        } catch {
          /* ignore */
        }
        throw new Error(
          t('File too large to edit (%s)', formatBytes(hinted)),
        );
      }

      const buf = await res.arrayBuffer();
      const byteSize = buf.byteLength;

      if (byteSize > EDITOR_HARD_LIMIT) {
        throw new Error(
          t('File too large to edit (%s)', formatBytes(byteSize)),
        );
      }
      if (looksBinary(buf)) {
        throw new Error(t('This file looks binary and cannot be edited as text'));
      }
      if (byteSize > EDITOR_SOFT_LIMIT && deps.confirm) {
        const ok = await deps.confirm(
          t(
            'This file is large (%s). Editing may be slow. Continue?',
            formatBytes(byteSize),
          ),
          {
            title: t('Large file'),
            okLabel: t('Edit'),
            cancelLabel: t('Cancel'),
            icon: 'warning',
          },
        );
        if (!ok) {
          close();
          return;
        }
      }

      const text = decodeTextBuffer(buf);
      const perfMode = isPerfDoc(byteSize, text.length);

      let nextText = text;
      let nextDirty = false;
      let fromDraft = false;
      const b = baseUrl();
      if (!sameFile && b) {
        const draft = readEditorDraft(b, item.path);
        if (draft && draft.text !== text) {
          if (deps.confirm) {
            const restore = await deps.confirm(
              t('A local draft was found for this file. Restore it?'),
              {
                title: t('Restore draft'),
                okLabel: t('Restore'),
                cancelLabel: t('Discard draft'),
                icon: 'edit',
              },
            );
            if (restore) {
              nextText = draft.text;
              nextDirty = true;
              fromDraft = true;
            } else {
              clearEditorDraft(b, item.path);
            }
          } else {
            nextText = draft.text;
            nextDirty = true;
            fromDraft = true;
          }
        } else if (draft) {
          clearEditorDraft(b, item.path);
        }
      }

      state.value = {
        ...state.value,
        text: nextText,
        original: text,
        etag,
        byteSize,
        loading: false,
        error: null,
        perfMode,
        fromDraft,
      };
      dirty.value = nextDirty;
      if (fromDraft) deps.toast.show(t('Draft restored'));
    } catch (e) {
      state.value = {
        ...state.value,
        loading: false,
        error: errorMessage(e),
      };
    }
  }

  function setText(value: string) {
    const orig = state.value.original;
    state.value = { ...state.value, text: value, fromDraft: false };
    dirty.value =
      value.length !== orig.length || value !== orig;
    if (dirty.value) flushDraftSoon();
    else clearDraftFor(state.value.item);
  }

  async function save(forceOverwrite = false): Promise<boolean> {
    const client = deps.getClient();
    const item = state.value.item;
    if (!client || !item || state.value.saving) return false;
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    state.value = { ...state.value, saving: true, error: null };
    try {
      const contentType = item.mime || 'text/plain; charset=utf-8';
      const body = new Blob([state.value.text], { type: contentType });
      const res = await client.put(item.path, body, {
        contentType,
        etag: forceOverwrite ? undefined : state.value.etag || undefined,
      });
      const nextEtag =
        res.headers.get('ETag') || res.headers.get('etag') || state.value.etag;
      const byteSize = body.size || approxUtf8Bytes(state.value.text);
      state.value = {
        ...state.value,
        original: state.value.text,
        etag: nextEtag,
        byteSize,
        saving: false,
        perfMode: isPerfDoc(byteSize, state.value.text.length),
        fromDraft: false,
      };
      markClean();
      clearDraftFor(item);
      deps.toast.show(t('Saved'));
      return true;
    } catch (e) {
      if (
        !forceOverwrite &&
        e instanceof DavError &&
        e.status === 412
      ) {
        state.value = { ...state.value, saving: false, error: null };
        try {
          await showConflict(state.value.text, item);
        } catch (fetchErr) {
          // Fall back to simple actions if we cannot load the server copy.
          if (deps.pickAction) {
            const choice = await deps.pickAction(t('DavErrPreconditionFailedDetail'), {
              title: t('DavErrPreconditionFailed'),
              icon: 'warning',
              actions: [
                { id: 'reload', label: t('Reload') },
                { id: 'overwrite', label: t('Overwrite'), primary: true },
                { id: 'cancel', label: t('Cancel') },
              ],
            });
            if (choice === 'overwrite') return save(true);
            if (choice === 'reload' && state.value.item) {
              const keepDirty = dirty.value;
              const draft = state.value.text;
              await open(state.value.item);
              if (keepDirty && state.value.open && !state.value.error) {
                state.value = { ...state.value, text: draft };
                dirty.value = true;
                flushDraftSoon();
                deps.toast.show(
                  t('Reloaded from server — your edits are still in the buffer'),
                );
              } else {
                deps.toast.show(t('Reloaded from server'));
              }
            }
          } else {
            const msg = errorMessage(fetchErr);
            state.value = { ...state.value, saving: false, error: msg };
            deps.toast.error(msg);
          }
        }
        return false;
      }
      const msg = errorMessage(e);
      state.value = { ...state.value, saving: false, error: msg };
      deps.toast.error(msg);
      return false;
    }
  }

  async function resolveConflict(
    choice: 'overwrite' | 'server' | 'cancel',
  ): Promise<boolean> {
    const c = conflict.value;
    conflict.value = null;
    if (!c || choice === 'cancel') return false;
    if (choice === 'overwrite') return save(true);
    state.value = {
      ...state.value,
      text: c.theirs,
      original: c.theirs,
      etag: c.theirsEtag,
      byteSize: approxUtf8Bytes(c.theirs),
      fromDraft: false,
      perfMode: isPerfDoc(approxUtf8Bytes(c.theirs), c.theirs.length),
    };
    dirty.value = false;
    clearDraftFor(state.value.item);
    deps.toast.show(t('Loaded server version'));
    return true;
  }

  /** Manual compare — same conflict UI without a failed save. */
  async function compareWithServer(): Promise<boolean> {
    const item = state.value.item;
    if (!item || state.value.loading) return false;
    try {
      await showConflict(state.value.text, item);
      if (
        conflict.value &&
        conflict.value.yours === conflict.value.theirs
      ) {
        conflict.value = null;
        deps.toast.show(t('No differences from server'));
        return false;
      }
      return conflict.value != null;
    } catch (e) {
      deps.toast.error(errorMessage(e));
      return false;
    }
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
