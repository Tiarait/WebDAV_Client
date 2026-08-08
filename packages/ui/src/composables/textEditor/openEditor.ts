import type { Ref } from 'vue';
import type { DavClient, DavResource } from '@webdav-client/core';
import { formatBytes, errorMessage } from '../../format.js';
import { t } from '../../i18n/index.js';
import {
  clearEditorDraft,
  readEditorDraft,
} from '../../editor/editorDraft.js';
import {
  decodeTextBuffer,
  isPerfDoc,
  looksBinary,
} from '../../editor/textLimits.js';
import { getRuntimeLimits } from '../../limits/runtimeLimits.js';
import type { useToast } from '../useToast.js';
import {
  contentLengthHint,
  isAbortError,
  readBodyCapped,
} from './bodyFetch.js';
import { emptyEditorState, type TextEditorState } from './types.js';

export interface OpenEditorDeps {
  getClient: () => DavClient | null;
  getBaseUrl: () => string;
  toast: ReturnType<typeof useToast>;
  confirm?: (
    message: string,
    opts?: { title?: string; okLabel?: string; cancelLabel?: string; icon?: string },
  ) => Promise<boolean>;
  state: Ref<TextEditorState>;
  dirty: Ref<boolean>;
  /** Abort controller for the in-flight load; replaced on each open. */
  getLoadAbort: () => AbortController | null;
  setLoadAbort: (ac: AbortController | null) => void;
  close: () => void;
}

/** GET file into the editor buffer (size/binary guards, draft restore). */
export async function openEditorFile(
  deps: OpenEditorDeps,
  item: DavResource,
): Promise<void> {
  const client = deps.getClient();
  if (!client || item.isDir) return;

  deps.getLoadAbort()?.abort();
  const ac = new AbortController();
  deps.setLoadAbort(ac);

  const hard = getRuntimeLimits().editorHardBytes;
  const soft = getRuntimeLimits().editorSoftBytes;
  if (item.size != null && item.size > hard) {
    deps.state.value = {
      ...emptyEditorState(),
      open: true,
      item,
      loading: false,
      error: t('File too large to edit (%s)', formatBytes(item.size)),
    };
    deps.dirty.value = false;
    return;
  }

  const sameFile =
    deps.state.value.open && deps.state.value.item?.path === item.path;
  // Keep prior buffer while reloading the same path (412 conflict / Retry).
  deps.state.value = {
    ...(sameFile ? deps.state.value : emptyEditorState()),
    open: true,
    item,
    loading: true,
    error: null,
    fromDraft: false,
    ...(sameFile
      ? {}
      : {
          text: '',
          original: '',
          etag: null,
          byteSize: 0,
          perfMode: false,
          hadBom: false,
        }),
  };
  if (!sameFile) deps.dirty.value = false;

  try {
    const res = await client.get(item.path, ac.signal);
    if (ac.signal.aborted) return;
    const etag =
      res.headers.get('ETag') || res.headers.get('etag') || item.etag;

    const hinted = contentLengthHint(res, item);
    if (hinted != null && hinted > hard) {
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      throw new Error(t('File too large to edit (%s)', formatBytes(hinted)));
    }

    const buf = await readBodyCapped(res, hard, ac.signal);
    if (ac.signal.aborted) return;
    const byteSize = buf.byteLength;

    if (looksBinary(buf)) {
      throw new Error(t('This file looks binary and cannot be edited as text'));
    }
    if (byteSize > soft && deps.confirm) {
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
        deps.close();
        return;
      }
    }

    const { text, hadBom } = decodeTextBuffer(buf);
    const perfMode = isPerfDoc(byteSize, text.length);

    let nextText = text;
    let nextDirty = false;
    let fromDraft = false;
    const b = deps.getBaseUrl();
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

    if (ac.signal.aborted) return;
    deps.state.value = {
      ...deps.state.value,
      text: nextText,
      original: text,
      etag,
      byteSize,
      loading: false,
      error: null,
      perfMode,
      fromDraft,
      hadBom,
    };
    deps.dirty.value = nextDirty;
    if (fromDraft) deps.toast.show(t('Draft restored'));
  } catch (e) {
    if (isAbortError(e) || ac.signal.aborted) return;
    deps.state.value = {
      ...deps.state.value,
      loading: false,
      error: errorMessage(e),
    };
  } finally {
    if (deps.getLoadAbort() === ac) deps.setLoadAbort(null);
  }
}
