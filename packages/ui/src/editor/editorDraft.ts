/** Local draft buffer for the text editor (crash / reload recovery). */

export const EDITOR_DRAFT_PREFIX = 'wd_edraft:v1:';
/** Skip persisting huge buffers (still editable in memory). */
export const EDITOR_DRAFT_MAX_CHARS = 1.5 * 1024 * 1024;
export const EDITOR_DRAFT_DEBOUNCE_MS = 900;

export interface EditorDraft {
  baseUrl: string;
  path: string;
  text: string;
  etag: string | null;
  savedAt: number;
}

export function editorDraftKey(baseUrl: string, path: string): string {
  return `${EDITOR_DRAFT_PREFIX}${encodeURIComponent(baseUrl)}:${encodeURIComponent(path)}`;
}

export function readEditorDraft(
  baseUrl: string,
  path: string,
): EditorDraft | null {
  if (!baseUrl || !path || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(editorDraftKey(baseUrl, path));
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<EditorDraft>;
    if (typeof o.text !== 'string' || typeof o.path !== 'string') return null;
    if (o.path !== path) return null;
    return {
      baseUrl: String(o.baseUrl || baseUrl),
      path: o.path,
      text: o.text,
      etag: o.etag ?? null,
      savedAt: typeof o.savedAt === 'number' ? o.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function writeEditorDraft(draft: EditorDraft): boolean {
  if (typeof localStorage === 'undefined') return false;
  if (draft.text.length > EDITOR_DRAFT_MAX_CHARS) return false;
  try {
    localStorage.setItem(
      editorDraftKey(draft.baseUrl, draft.path),
      JSON.stringify(draft),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearEditorDraft(baseUrl: string, path: string): void {
  if (!baseUrl || !path || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(editorDraftKey(baseUrl, path));
  } catch {
    /* ignore */
  }
}
