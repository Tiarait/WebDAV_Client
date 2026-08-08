import type { DavResource } from '@webdav-client/core';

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
  /** Original file started with a UTF-8 BOM — restore on save. */
  hadBom: boolean;
}

export function emptyEditorState(): TextEditorState {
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
    hadBom: false,
  };
}
