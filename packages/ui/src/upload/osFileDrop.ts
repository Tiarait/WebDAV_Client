/**
 * OS drag-and-drop file collection — pred `isOsFileDrag` / `collectFilesFromItems`
 * (original filemanager core).
 *
 * Browsers expose `File.webkitRelativePath` as read-only for entries walked via
 * `webkitGetAsEntry`, so folder drops stash their relative path on `_wdRelPath`
 * instead (read by `dav/uploadQueue.ts`'s `relPathOf`).
 */

const DRAG_TYPE = 'application/x-wd-transfer';

export type WdFile = File & { _wdRelPath?: string };

/** True for a native OS file/folder drag — false for our in-app item drag (`useDragTransfer`). */
export function isOsFileDrag(e: DragEvent): boolean {
  const dt = e.dataTransfer;
  if (!dt) return false;
  const types = Array.from(dt.types || []);
  if (types.includes(DRAG_TYPE)) return false;
  return types.includes('Files') || types.includes('application/x-moz-file');
}

function setRelPath(file: File, rel: string): void {
  try {
    (file as WdFile)._wdRelPath = rel;
  } catch {
    /* read-only in some browsers — resolveDestPath falls back to file.name */
  }
}

function relPathOf(file: File): string {
  return (file as WdFile)._wdRelPath || file.name;
}

function readEntryFile(entry: FileSystemFileEntry): Promise<File | null> {
  return new Promise((resolve) => {
    try {
      entry.file(resolve, () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

function readDirBatch(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve) => {
    try {
      reader.readEntries(resolve, () => resolve([]));
    } catch {
      resolve([]);
    }
  });
}

/** Recursively walks a dropped entry (file or directory), pushing files with `_wdRelPath` set. */
async function walkEntry(entry: FileSystemEntry, pathPrefix: string, out: File[]): Promise<void> {
  if (entry.isFile) {
    const file = await readEntryFile(entry as FileSystemFileEntry);
    if (file) {
      setRelPath(file, pathPrefix ? `${pathPrefix}/${file.name}` : file.name);
      out.push(file);
    }
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const newPrefix = pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name;
  for (;;) {
    const batch = await readDirBatch(reader);
    if (!batch.length) break;
    await Promise.all(batch.map((child) => walkEntry(child, newPrefix, out)));
  }
}

function dedupe(files: File[]): File[] {
  const seen = new Set<string>();
  const unique: File[] = [];
  for (const file of files) {
    const key = `${relPathOf(file)}::${file.size}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(file);
  }
  return unique;
}

/**
 * Collects files from a drop's `DataTransfer`, recursing into folders via
 * `webkitGetAsEntry` when available. Falls back to `dt.files` for browsers
 * without the entries API.
 *
 * `webkitGetAsEntry` must be called synchronously during the drop handler.
 */
export async function collectFilesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const flat = Array.from(dt.files || []);
  const items = Array.from(dt.items || []);
  const out: File[] = [];

  // Snapshot entries synchronously — after an await, WKWebView clears them.
  const entries: FileSystemEntry[] = [];
  for (const item of items) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.() ?? null;
    if (entry) entries.push(entry);
  }

  const hasDir = entries.some((e) => e.isDirectory);
  if (flat.length && !hasDir) {
    return dedupe(flat);
  }

  if (entries.length) {
    const walks = entries.map((entry) => walkEntry(entry, '', out));
    let timedOut = false;
    await Promise.race([
      Promise.all(walks),
      new Promise<void>((resolve) => {
        window.setTimeout(() => {
          timedOut = true;
          resolve();
        }, 8_000);
      }),
    ]);
    if (out.length) return dedupe(out);
    if (timedOut && flat.length) return dedupe(flat);
  }

  if (flat.length) return dedupe(flat);
  return dedupe(out);
}
