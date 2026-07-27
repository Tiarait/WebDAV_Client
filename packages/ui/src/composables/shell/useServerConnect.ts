import type { Ref } from 'vue';
import { ref } from 'vue';
import type { useAppLog } from '../useAppLog.js';
import type { useClipboard } from '../useClipboard.js';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useSearch } from '../useSearch.js';
import type { useSelection } from '../useSelection.js';
import type { useServersRegistry } from '../useServersRegistry.js';
import type { useToast } from '../useToast.js';
import { nextFreeServerColor, type ServerColor } from '../serverColors.js';
import { t } from '../../i18n/index.js';

export interface ConnectPrefill {
  url: string;
  user: string;
  label: string;
  color?: ServerColor;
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
    },
    opts: { silent?: boolean; path?: string } = {},
  ) {
    // Landing path is explicit (pin / hash) or server root — never a remembered folder.
    const target = opts.path?.trim() || '/';
    await dav.connect(payload.url, payload.username, payload.password, {
      path: target,
    });
    if (!dav.session.value) {
      log.error(dav.error.value || t('Connect failed'));
      return;
    }
    const existing = payload.id
      ? servers.servers.value.find((s) => s.id === payload.id)
      : undefined;
    const rec = await servers.upsert({
      id: payload.id,
      url: payload.url,
      user: payload.username,
      password: payload.password,
      label: payload.label,
      color: payload.color,
      locked: existing?.locked,
    });
    if (!opts.silent) {
      toast.show(t('Connected to %s', rec.label));
    }
    log.info(`Connected ${rec.url}`);
  }

  /** Pred: open add panel without disconnecting the current session. */
  function onAddServer() {
    connectPrefill.value = {
      url: '',
      user: '',
      label: '',
      color: nextFreeServerColor(servers.takenColors()),
    };
    connectHeading.value = 'Add server';
    connectPanel.value = { open: true, mode: 'add', serverId: null };
  }

  async function onEditServer(id: string) {
    const rec = servers.servers.value.find((s) => s.id === id);
    if (!rec) return;
    connectPrefill.value = {
      url: rec.url,
      user: rec.user,
      label: rec.label,
      color: rec.color,
    };
    connectHeading.value = 'Settings';
    connectPanel.value = { open: true, mode: 'edit', serverId: id };
  }

  function closeConnectPanel() {
    connectPanel.value = { open: false, mode: 'add', serverId: null };
  }

  /** Submit from the add/edit overlay (not the boot-time connect screen). */
  async function onConnectPanelSubmit(payload: {
    url: string;
    username: string;
    password: string;
    label: string;
    color?: import('../serverColors.js').ServerColor;
  }) {
    const panel = connectPanel.value;
    if (panel.mode === 'edit' && panel.serverId) {
      const id = panel.serverId;
      const existing = servers.servers.value.find((s) => s.id === id);
      const url = existing?.locked ? existing.url : payload.url;
      const existingPw = payload.password || (await servers.getPassword(id));
      await servers.upsert({
        id,
        url,
        user: payload.username,
        password: existingPw,
        label: payload.label,
        color: payload.color,
        locked: existing?.locked,
      });
      toast.show(t('Saved'));
      closeConnectPanel();
      if (servers.activeId.value === id) {
        await onConnect(
          {
            id,
            url,
            username: payload.username,
            password: existingPw,
            label: payload.label,
            color: payload.color,
          },
          { silent: true },
        );
      }
      return;
    }
    await onConnect(payload);
    if (dav.session.value) closeConnectPanel();
  }

  async function onActivateServer(
    id: string,
    opts: { silent?: boolean; path?: string } = {},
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
    };
    connectHeading.value = 'Connect to WebDAV';
    await onConnect(
      {
        id: rec.id,
        url: rec.url,
        username: rec.user,
        password,
        label: rec.label,
        color: rec.color,
      },
      { ...opts, silent: true, path: target },
    );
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
    await servers.remove(id);
    localStorage.removeItem(pathKey(id));
    toast.show(t('Server removed'));
    log.info(`Removed server ${id}`);
    if (wasActive) {
      showingTree.value = false;
      dav.disconnect();
    }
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
