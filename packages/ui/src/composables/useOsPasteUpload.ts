import { onMounted, onUnmounted } from 'vue';
import { t } from '../i18n/index.js';
import type { AskPrompt } from './useDialogs.js';

/** Matches pred's `IMAGE_MIME_REGEX` (original filemanager core). */
const IMAGE_MIME_REGEX = /^image\/(p?jpeg|gif|png|webp)$/i;
/** Clipboard image blobs typically arrive with this generic Chrome/Firefox filename. */
const GENERIC_IMAGE_NAME = /^image\.(png|jpe?g|gif|webp)$/i;

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

function extOf(mime: string): string {
  const m = IMAGE_MIME_REGEX.exec(mime);
  const kind = m?.[1]?.toLowerCase();
  return kind === 'pjpeg' ? 'jpg' : kind === 'jpeg' ? 'jpg' : kind || 'png';
}

/** Suggests a rename-dialog default for an unnamed clipboard image, pred-style. */
function suggestImageName(file: File): string {
  if (file.name && !GENERIC_IMAGE_NAME.test(file.name)) return file.name;
  return `paste-${Date.now()}.${extOf(file.type)}`;
}

function renameFile(file: File, name: string): File {
  return new File([file], name, { type: file.type, lastModified: file.lastModified });
}

/**
 * OS clipboard paste → upload, mirroring pred's `initPasteHandler`. Separate from
 * the in-app DAV clipboard paste (`Ctrl+V` via `useShellHotkeys`'s keydown
 * listener) — the two never collide since staging a DAV cut/copy doesn't put
 * real files on the system clipboard.
 */
export function useOsPasteUpload(deps: {
  isActive: () => boolean;
  onFiles: (files: File[]) => void | Promise<void>;
  prompt: AskPrompt;
}) {
  async function onPaste(e: ClipboardEvent) {
    if (isEditableTarget(e.target) || !deps.isActive()) return;
    const items = Array.from(e.clipboardData?.items ?? []);
    const fileItems = items.filter((it) => it.kind === 'file' || IMAGE_MIME_REGEX.test(it.type));
    if (!fileItems.length) return;
    e.preventDefault();

    let files = fileItems
      .map((it) => it.getAsFile())
      .filter((f): f is File => !!f);
    if (!files.length) return;

    if (files.length === 1 && IMAGE_MIME_REGEX.test(files[0]!.type)) {
      const suggested = suggestImageName(files[0]!);
      const name = await deps.prompt({
        title: t('Upload this file?'),
        defaultValue: suggested,
        okLabel: t('Confirm'),
        icon: 'upload',
      });
      if (!name) return;
      files = [renameFile(files[0]!, name)];
    }

    await deps.onFiles(files);
  }

  onMounted(() => window.addEventListener('paste', onPaste));
  onUnmounted(() => window.removeEventListener('paste', onPaste));
}
