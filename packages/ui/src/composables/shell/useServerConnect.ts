import type { Ref } from 'vue';
import { ref } from 'vue';
import type { useAppLog } from '../useAppLog.js';
import type { useClipboard } from '../useClipboard.js';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useSearch } from '../useSearch.js';
import type { useSelection } from '../useSelection.js';
import {
  BUILTIN_SERVER_ID,
  type useServersRegistry,
} from '../useServersRegistry.js';
import type { useToast } from '../useToast.js';
import { nextFreeServerColor, type ServerColor } from '../serverColors.js';
import { t } from '../../i18n/index.js';
import { readHostUserName } from '../hostUser.js';
import { assertReachableDavUrl } from '../davUrlGuard.js';
import { type ServerKind } from '../../dav/folderArchive.js';
import { refreshFolderArchiveCapability } from '../../dav/folderArchiveSync.js';
import { refreshServerImageThumbsCapability } from '../../dav/serverThumbsState.js';
import { refreshServerSyncCapability } from '../../dav/serverSyncState.js';

export interface ConnectPrefill {
  url: string;
  user: string;
  label: string;
  color?: ServerColor;
  kind?: ServerKind;
}

export interface ConnectPanelState {
  open: boolean;
  mode: 'add' | 'edit';
  serverId: string | null;
}

export interface ServerConnectDeps {
  dav: ReturnType<typeof useDavSession>;
  servers: ReturnType<typeof useServersRegistry>;
  dialogs: ReturnType<typeof useDialogs>;
  toast: ReturnType<typeof useToast>;
  log: ReturnType<typeof useAppLog>;
  selection: ReturnType<typeof useSelection>;
  clipboard: ReturnType<typeof useClipboard>;
  search: ReturnType<typeof useSearch>;
  showingTree: Ref<boolean>;
  connectPrefill: Ref<ConnectPrefill>;
  connectHeading: Ref<string>;
  /** Extra servers require a host proxy on locked embeds. */
  canAddServer: () => boolean;
}

/** Connect / add / switch / remove / disconnect WebDAV servers. */
export function useServerConnect(deps: ServerConnectDeps) {
  const {
    dav,
    servers,
    dialogs,
    toast,
    log,
    selection,
    clipboard,
    search,
    showingTree,
    connectPrefill,
    connectHeading,
    canAddServer,
  } = deps;

  const connectPanel = ref<ConnectPanelState>({
    open: false,
    mode: 'add',
    serverId: null,
  });

  async function onConnect(
    payload: {
      url: string;
      username: string;
      password: string;
      label: string;
      id?: string;
      color?: import('../serverColors.js').ServerColor;
      kind?: ServerKind;
    },
    opts: { silent?: boolean; path?: string } = {},
  ): Promise<boolean> {
    // Landing path is explicit (pin / hash) or server root — never a remembered folder.
    const target = opts.path?.trim() || '/';
    const ok = await dav.connect(payload.url, payload.username, payload.password, {
      path: target,
    });
    if (!ok || !dav.session.value) {
      log.error(dav.error.value || t('Connect failed'));
      return false;
    }
    // Session may have resolved host Basic Auth identity (config-js userName).
    const username =
      dav.session.value.username ||
      payload.username.trim() ||
      readHostUserName();
    const existing = payload.id
      ? servers.servers.value.find((s) => s.id === payload.id)
      : undefined;
    const kindPref = 'auto';
    let rec;
    try {
      rec = await servers.upsert({
        id: payload.id,
        url: payload.url,
        user: username,
        password: payload.password,
        label: payload.label,
        color: payload.color,
        locked: existing?.locked,
        kind: kindPref,
      });
    } catch (e) {
      // Connected, but registry write failed — still surface the error.
      log.error(e instanceof Error ? e.message : String(e));
      throw e;
    }
    await refreshFolderArchiveForServer(rec.id, dav.session.value.client, kindPref);
    void refreshServerImageThumbsCapability({ client: dav.session.value.client });
    void refreshServerSyncCapability({ client: dav.session.value.client });
    if (!opts.silent) {
      toast.show(t('Connected to %s', rec.label));
    }
    log.info(`Connected ${rec.url}`);
    return true;
  }

  async function refreshFolderArchiveForServer(
    serverId: string,
    client: import('@webdav-client/core').DavClient,
    kindPref: ServerKind = 'auto',
  ) {
    await refreshFolderArchiveCapability({
      serverId,
      client,
      kindPref,
      persist: (adapter) => servers.patch(serverId, { folderArchive: adapter }),
    });
  }


  /** Fresh form: do not carry a previous connect failure into Add/Edit. */
  function openConnectPanel(
    next: ConnectPanelState,
    opts: { keepError?: boolean } = {},
  ) {
    if (!opts.keepError) dav.error.value = null;
    connectPanel.value = next;
  }

  /** Pred: open add panel without disconnecting the current session. */
  function onAddServer() {
    if (!canAddServer()) return;
    connectPrefill.value = {
      url: '',
      user: '',
      label: '',
      color: nextFreeServerColor(servers.takenColors()),
      kind: 'auto',
    };
    connectHeading.value = 'Add server';
    openConnectPanel({ open: true, mode: 'add', serverId: null });
  }

  async function onEditServer(id: string) {
    const rec = servers.servers.value.find((s) => s.id === id);
    if (!rec) return;
    connectPrefill.value = {
      url: rec.url,
      user: rec.user,
      label: rec.label,
      color: rec.color,
      kind: 'auto',
    };
    connectHeading.value = 'Settings';
    openConnectPanel({ open: true, mode: 'edit', serverId: id });
  }

  /** Edit panel with current dav.error (failed activate / reconnect). */
  function openServerSettingsWithError(id: string) {
    const rec = servers.servers.value.find((s) => s.id === id);
    if (!rec) return;
    connectPrefill.value = {
      url: rec.url,
      user: rec.user,
      label: rec.label,
      color: rec.color,
      kind: 'auto',
    };
    connectHeading.value = 'Settings';
    openConnectPanel({ open: true, mode: 'edit', serverId: id }, { keepError: true });
  }

  function closeConnectPanel() {
    const wasOpen = connectPanel.value.open;
    connectPanel.value = { open: false, mode: 'add', serverId: null };
    // Overlay and empty-state share dav.error — clear on dismiss so Cancel
    // does not leave a connect failure in the listing (or a stale alert).
    if (wasOpen && dav.error.value) {
      dav.error.value = null;
    }
  }

  /** Submit from the add/edit overlay (not the boot-time connect screen). */
  async function onConnectPanelSubmit(payload: {
    url: string;
    username: string;
    password: string;
    label: string;
    color?: import('../serverColors.js').ServerColor;
    kind?: ServerKind;
  }) {
    const panel = connectPanel.value;
    if (panel.mode === 'edit' && panel.serverId) {
      const id = panel.serverId;
      const existing = servers.servers.value.find((s) => s.id === id);
      const url = existing?.locked ? existing.url : payload.url;
      try {
        assertReachableDavUrl(url);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        dav.error.value = msg;
        log.error(msg);
        return;
      }
      const existingPw = payload.password || (await servers.getPassword(id));
      await servers.upsert({
        id,
        url,
        user: payload.username,
        password: existingPw,
        label: payload.label,
        color: payload.color,
        locked: existing?.locked,
        kind: 'auto',
      });
      // Reconnect when this is the active server, or when there is no session
      // (failed activate → settings dialog → Save should retry connect).
      const shouldConnect =
        !dav.session.value || servers.activeId.value === id;
      if (shouldConnect) {
        const ok = await onConnect(
          {
            id,
            url,
            username: payload.username,
            password: existingPw,
            label: payload.label,
            color: payload.color,
            kind: 'auto',
          },
          { silent: true },
        );
        // Keep the dialog open with the connect error (do not flash listing).
        if (!ok) return;
      }
      toast.show(t('Saved'));
      closeConnectPanel();
      return;
    }
    // Add: only close after a successful connect. A live session from another
    // server must not count as success (that used to dismiss the dialog and
    // leave the failure message in the file listing).
    const ok = await onConnect(payload);
    if (ok) closeConnectPanel();
  }

  async function onActivateServer(
    id: string,
    opts: {
      silent?: boolean;
      path?: string;
      /** When false, skip settings dialog on connect failure (boot restore). */
      openSettingsOnFail?: boolean;
    } = {},
  ) {
    const rec = servers.servers.value.find((s) => s.id === id);
    if (!rec) return;
    selection.clear();
    search.exit();
    // Sidebar click → root. Explicit path only from pins / deep links / tags.
    const target = opts.path?.trim() || '/';
    if (servers.activeId.value === id && dav.session.value) {
      servers.setActive(id);
      if (target !== dav.path.value) await dav.openPath(target);
      return;
    }
    const password = await servers.getPassword(id);
    connectPrefill.value = {
      url: rec.url,
      user: rec.user,
      label: rec.label,
      color: rec.color,
      kind: 'auto',
    };
    connectHeading.value = 'Connect to WebDAV';
    const ok = await onConnect(
      {
        id: rec.id,
        url: rec.url,
        username: rec.user,
        password,
        label: rec.label,
        color: rec.color,
        kind: 'auto',
      },
      { ...opts, silent: true, path: target },
    );
    // User click / welcome: open this server’s settings with the error.
    // Boot restore stays on the welcome hub (no settings popup storm).
    if (!ok && opts.openSettingsOnFail !== false) {
      openServerSettingsWithError(id);
    }
  }

  async function onRemoveServer(id: string) {
    const rec = servers.servers.value.find((s) => s.id === id);
    if (rec?.locked) {
      toast.warning(t('This server cannot be removed'));
      return;
    }
    const ok = await dialogs.confirm(t('Remove server?'), {
      title: t('Remove server'),
      okLabel: t('Delete'),
      danger: true,
      icon: 'delete',
    });
    if (!ok) return;
    const wasActive = servers.activeId.value === id;
    // Prefer builtin, else first remaining — avoid empty Connect dialog.
    const fallback = wasActive
      ? servers.servers.value.find(
          (s) => s.id !== id && s.id === BUILTIN_SERVER_ID,
        ) ?? servers.servers.value.find((s) => s.id !== id)
      : null;
    await servers.remove(id);
    localStorage.removeItem(pathKey(id));
    toast.show(t('Server removed'));
    log.info(`Removed server ${id}`);
    if (!wasActive) return;

    selection.clear();
    clipboard.clear();
    search.exit();
    showingTree.value = false;
    closeConnectPanel();
    if (fallback) {
      await onActivateServer(fallback.id, { silent: true, path: '/' });
      return;
    }
    dav.disconnect();
    connectHeading.value = 'Connect to WebDAV';
  }

  function onDisconnect() {
    showingTree.value = false;
    selection.clear();
    clipboard.clear();
    search.exit();
    servers.setActive(null);
    dav.disconnect();
    closeConnectPanel();
    connectHeading.value = 'Connect to WebDAV';
    log.info('Disconnected');
  }

  return {
    connectPanel,
    onConnect,
    onAddServer,
    onEditServer,
    closeConnectPanel,
    onConnectPanelSubmit,
    onActivateServer,
    onRemoveServer,
    onDisconnect,
  };
}

function pathKey(serverId: string): string {
  return `wd_server_path_${serverId}`;
}
