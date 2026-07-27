import { onMounted, onUnmounted, ref } from 'vue';
import type { Platform } from '@webdav-client/platform-api';
import { collectFilesFromDataTransfer, isOsFileDrag } from '../upload/osFileDrop.js';

/**
 * Window-level OS file/folder drag-and-drop → upload.
 *
 * Desktop with `shell.listenOsFileDrop`: Tauri native paths (full disk speed).
 * Web / fallback: HTML5 DataTransfer → `File` blobs.
 */
export function useOsFileDrop(
  onDropFiles: (files: File[]) => void | Promise<void>,
  isActive: () => boolean,
  options: {
    platform?: Platform | null;
    onDropPaths?: (paths: string[]) => void | Promise<void>;
  } = {},
) {
  const dragging = ref(false);
  let counter = 0;
  let gestureActive = false;
  let unlistenNative: (() => void) | null = null;

  function reset() {
    counter = 0;
    gestureActive = false;
    setDragging(false);
  }

  /**
   * OS-drop hover UI is TransferDock (expanded + its own blur).
   * Do not use body.dragging — that activates the old full-window .bg blur overlay.
   */
  function setDragging(on: boolean) {
    dragging.value = on;
    document.body.classList.toggle('wd-os-drop', on);
  }

  function onDragOver(e: DragEvent) {
    if (!isOsFileDrag(e) && !gestureActive) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }

  function onDragEnter(e: DragEvent) {
    if (!isOsFileDrag(e)) return;
    e.preventDefault();
    if (!isActive()) return;
    gestureActive = true;
    if (!counter) setDragging(true);
    counter += 1;
  }

  function onDragLeave(e: DragEvent) {
    if (!isOsFileDrag(e) && !gestureActive) return;
    e.preventDefault();
    if (!counter) return;
    counter -= 1;
    if (!counter) {
      setDragging(false);
      gestureActive = false;
    }
  }

  async function onWindowDrop(e: DragEvent) {
    const osDrag = isOsFileDrag(e) || gestureActive;
    if (!osDrag) return;
    e.preventDefault();
    e.stopPropagation();
    const wasActive = isActive();
    counter = 0;
    gestureActive = false;
    if (!wasActive) {
      setDragging(false);
      return;
    }
    const dt = e.dataTransfer;
    if (!dt) {
      setDragging(false);
      return;
    }
    try {
      const files = await collectFilesFromDataTransfer(dt);
      if (!files.length) return;
      // Start handler (should open dock sync), then leave hover → panel.
      const done = onDropFiles(files);
      setDragging(false);
      await done;
    } catch (err) {
      console.error('[os-drop]', err);
    } finally {
      setDragging(false);
    }
  }

  function onDragEnd() {
    reset();
  }

  onMounted(() => {
    const listen = options.platform?.shell.listenOsFileDrop;
    const onPaths = options.onDropPaths;
    if (listen && onPaths) {
      void listen({
        onEnter() {
          if (!isActive()) return;
          setDragging(true);
        },
        onLeave() {
          setDragging(false);
        },
        async onDrop(paths) {
          if (!isActive() || !paths.length) {
            setDragging(false);
            return;
          }
          try {
            const done = onPaths(paths);
            // Leave hover after handler starts (dock should already be open).
            setDragging(false);
            await done;
          } finally {
            setDragging(false);
          }
        },
      }).then((un) => {
        unlistenNative = un;
      });
      // Native Tauri drop replaces HTML5 OS-file drop; skip HTML5 listeners.
      return;
    }

    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onWindowDrop);
    window.addEventListener('dragend', onDragEnd);
  });

  onUnmounted(() => {
    reset();
    unlistenNative?.();
    unlistenNative = null;
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('dragenter', onDragEnter);
    window.removeEventListener('dragleave', onDragLeave);
    window.removeEventListener('drop', onWindowDrop);
    window.removeEventListener('dragend', onDragEnd);
  });

  return { dragging };
}
