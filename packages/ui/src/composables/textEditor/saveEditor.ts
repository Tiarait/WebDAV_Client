import type { Ref } from 'vue';
import { DavError, type DavClient, type DavResource } from '@webdav-client/core';
import { errorMessage } from '../../format.js';
import { t } from '../../i18n/index.js';
import {
  approxUtf8Bytes,
  contentTypeWithUtf8,
  encodeTextForSave,
  isPerfDoc,
} from '../../editor/textLimits.js';
import type { AskAction } from '../useDialogs.js';
import type { useToast } from '../useToast.js';
import { fetchEtagAfterPut, fetchRemoteText } from './bodyFetch.js';
import type { EditorConflict, TextEditorState } from './types.js';

export interface SaveEditorDeps {
  getClient: () => DavClient | null;
  toast: ReturnType<typeof useToast>;
  pickAction?: AskAction;
  state: Ref<TextEditorState>;
  dirty: Ref<boolean>;
  conflict: Ref<EditorConflict | null>;
  clearDraftFor: (item: DavResource | null) => void;
  flushDraftSoon: () => void;
  markClean: () => void;
  /** Re-open same path (412 fallback Reload). */
  reopen: (item: DavResource) => Promise<void>;
  getLoadAbort: () => AbortController | null;
}

async function showConflict(
  deps: SaveEditorDeps,
  yours: string,
  item: DavResource,
): Promise<void> {
  const client = deps.getClient();
  if (!client) return;
  const remote = await fetchRemoteText(client, item, deps.getLoadAbort()?.signal);
  if (!remote) return;
  deps.conflict.value = {
    yours,
    theirs: remote.text,
    theirsEtag: remote.etag,
    path: item.path,
    name: item.name,
  };
}

/** PUT with If-Match; on 412 opens conflict sheet (or action fallback). */
export async function saveEditorFile(
  deps: SaveEditorDeps,
  forceOverwrite = false,
): Promise<boolean> {
  const client = deps.getClient();
  const item = deps.state.value.item;
  if (!client || !item || deps.state.value.saving) return false;

  deps.state.value = { ...deps.state.value, saving: true, error: null };
  // Snapshot before await — typing during PUT must not become "Saved" original.
  const savedText = deps.state.value.text;
  const hadBom = deps.state.value.hadBom;
  try {
    const contentType = contentTypeWithUtf8(item.mime);
    const body = encodeTextForSave(savedText, hadBom);
    const res = await client.put(item.path, body, {
      contentType,
      etag: forceOverwrite ? undefined : deps.state.value.etag || undefined,
    });
    let nextEtag =
      res.headers.get('ETag') || res.headers.get('etag') || null;
    if (!nextEtag) {
      nextEtag = await fetchEtagAfterPut(client, item.path, deps.state.value.etag);
    }
    const byteSize = body.size || approxUtf8Bytes(savedText);
    const liveText = deps.state.value.text;
    const stillDirty = liveText !== savedText;
    deps.state.value = {
      ...deps.state.value,
      original: savedText,
      etag: nextEtag,
      byteSize,
      saving: false,
      perfMode: isPerfDoc(byteSize, liveText.length),
      fromDraft: false,
      hadBom,
    };
    if (stillDirty) {
      deps.dirty.value = true;
      deps.flushDraftSoon();
    } else {
      deps.markClean();
      deps.clearDraftFor(item);
    }
    deps.toast.show(t('Saved'));
    return true;
  } catch (e) {
    if (!forceOverwrite && e instanceof DavError && e.status === 412) {
      deps.state.value = { ...deps.state.value, saving: false, error: null };
      try {
        await showConflict(deps, savedText, item);
        // Same content as server but stale If-Match — refresh etag, treat as saved.
        const c = deps.conflict.value;
        if (c && c.yours === c.theirs) {
          deps.conflict.value = null;
          deps.state.value = {
            ...deps.state.value,
            original: savedText,
            etag: c.theirsEtag || deps.state.value.etag,
          };
          if (deps.state.value.text === savedText) {
            deps.markClean();
            deps.clearDraftFor(item);
          }
          deps.toast.show(t('Saved'));
          return true;
        }
      } catch (fetchErr) {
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
          if (choice === 'overwrite') return saveEditorFile(deps, true);
          if (choice === 'reload' && deps.state.value.item) {
            const keepDirty = deps.dirty.value;
            const draft = deps.state.value.text;
            await deps.reopen(deps.state.value.item);
            if (keepDirty && deps.state.value.open && !deps.state.value.error) {
              deps.state.value = { ...deps.state.value, text: draft };
              deps.dirty.value = true;
              deps.flushDraftSoon();
              deps.toast.show(
                t('Reloaded from server — your edits are still in the buffer'),
              );
            } else {
              deps.toast.show(t('Reloaded from server'));
            }
          }
        } else {
          const msg = errorMessage(fetchErr);
          deps.state.value = { ...deps.state.value, saving: false, error: msg };
          deps.toast.error(msg);
        }
      }
      return false;
    }
    const msg = errorMessage(e);
    deps.state.value = { ...deps.state.value, saving: false, error: msg };
    deps.toast.error(msg);
    return false;
  }
}

export async function resolveEditorConflict(
  deps: SaveEditorDeps,
  choice: 'overwrite' | 'server' | 'cancel',
): Promise<boolean> {
  const c = deps.conflict.value;
  deps.conflict.value = null;
  if (!c || choice === 'cancel') return false;
  if (choice === 'overwrite') return saveEditorFile(deps, true);
  deps.state.value = {
    ...deps.state.value,
    text: c.theirs,
    original: c.theirs,
    etag: c.theirsEtag,
    byteSize: approxUtf8Bytes(c.theirs),
    fromDraft: false,
    perfMode: isPerfDoc(approxUtf8Bytes(c.theirs), c.theirs.length),
  };
  deps.dirty.value = false;
  deps.clearDraftFor(deps.state.value.item);
  deps.toast.show(t('Loaded server version'));
  return true;
}

/** Manual compare — same conflict UI without a failed save. */
export async function compareEditorWithServer(
  deps: SaveEditorDeps,
): Promise<boolean> {
  const item = deps.state.value.item;
  if (!item || deps.state.value.loading) return false;
  try {
    await showConflict(deps, deps.state.value.text, item);
    if (
      deps.conflict.value &&
      deps.conflict.value.yours === deps.conflict.value.theirs
    ) {
      deps.conflict.value = null;
      deps.toast.show(t('No differences from server'));
      return false;
    }
    return deps.conflict.value != null;
  } catch (e) {
    deps.toast.error(errorMessage(e));
    return false;
  }
}
