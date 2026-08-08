import type { Platform } from '@webdav-client/platform-api';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useToast } from '../useToast.js';
import type { useUploadQueue, UploadRow } from '../useUploadQueue.js';
import type { DualPane } from './useDualPane.js';

export interface PaneUploadDeps {
  platform: Platform;
  dav: ReturnType<typeof useDavSession>;
  dialogs: ReturnType<typeof useDialogs>;
  toast: ReturnType<typeof useToast>;
  uploads: ReturnType<typeof useUploadQueue>;
  dualPane: { readonly value: boolean };
  activeServerId: () => string | null;
  dual: Pick<
    DualPane,
    'focusedPane' | 'secondaryClient' | 'secondaryServerId' | 'secondary'
  >;
}

/** Upload destination follows the focused dual pane (A = primary, B = secondary). */
export function createPaneUploadHandlers(deps: PaneUploadDeps) {
  const { platform, dav, dialogs, toast, uploads, dualPane, dual } = deps;
  const { focusedPane, secondaryClient, secondaryServerId, secondary } = dual;

  function uploadCtx() {
    if (!dav.session.value) return null;
    const onSecondary =
      dualPane.value &&
      focusedPane.value === 'b' &&
      secondaryClient.value &&
      secondaryServerId.value;
    return {
      client: onSecondary ? secondaryClient.value! : dav.session.value.client,
      destFolder: onSecondary ? secondary.path.value : dav.path.value,
      destServerId: onSecondary ? secondaryServerId.value : deps.activeServerId(),
      dialogs: { pickAction: dialogs.pickAction },
      onSuccess: () => {
        void dav.reload();
        if (dualPane.value) void secondary.reload();
      },
      nativeUpload: platform.shell.uploadFile,
      nativePathUpload: platform.shell.uploadFromPath,
      pickLocalPaths: platform.shell.pickUploadPaths
        ? (opts: { directory: boolean }) =>
            platform.shell.pickUploadPaths!({ directory: opts.directory })
        : undefined,
      expandUploadPaths: platform.shell.expandUploadPaths,
      // Desktop has no DAV proxy: webview XHR to LAN hosts hits CORS.
      // Always use native chunked PUT when available (threshold 0).
      nativeThreshold:
        platform.shell.uploadFile && !platform.adaptBrowserDavRequest ? 0 : undefined,
      adaptBrowserPut: platform.adaptBrowserDavRequest
        ? (url: string, headers: Record<string, string>) =>
            platform.adaptBrowserDavRequest!(url, headers)
        : undefined,
    };
  }

  function onUpload(files: FileList | File[]) {
    const ctx = uploadCtx();
    if (!ctx) return;
    uploads.open();
    return uploads.enqueue(files, ctx);
  }

  function onUploadPickFiles() {
    const ctx = uploadCtx();
    if (ctx) uploads.pickFiles(ctx);
  }

  function onUploadPickFolder() {
    const ctx = uploadCtx();
    if (ctx) uploads.pickFolder(ctx);
  }

  function onUploadShowError(row: UploadRow) {
    if (row.error) toast.error(row.error);
  }

  return {
    uploadCtx,
    onUpload,
    onUploadPickFiles,
    onUploadPickFolder,
    onUploadShowError,
  };
}
