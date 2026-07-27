import { onMounted, nextTick, type Ref } from 'vue';
import type { Platform } from '@webdav-client/platform-api';
import type { useDavSession } from '../useDavSession.js';
import type { useDialogs } from '../useDialogs.js';
import type { useToast } from '../useToast.js';
import {
  BUILTIN_SERVER_ID,
  hostLabel,
  type useServersRegistry,
} from '../useServersRegistry.js';
import type { useServerConnect, ConnectPrefill } from './useServerConnect.js';
import { resolveDavBaseUrl } from '../resolveDavBaseUrl.js';
import {
  findServerByHost,
  parseLocationHash,
} from '../locationHash.js';
import type { SettingsCategory } from '../../browser/settingsCategories.js';
import { t } from '../../i18n/index.js';

type Dav = ReturnType<typeof useDavSession>;
type Servers = ReturnType<typeof useServersRegistry>;
type ServerConnect = ReturnType<typeof useServerConnect>;

/**
 * First-load session restore: auto-connect / hash target / last active server.
 * Keeps `wd-booting` until finished so the connect form does not flash.
 */
export function useBootSession(opts: {
  platform: Platform;
  dav: Dav;
  servers: Servers;
  serverConnect: ServerConnect;
  dialogs: ReturnType<typeof useDialogs>;
  toast: ReturnType<typeof useToast>;
  autoTried: Ref<boolean>;
  sessionRestoring: Ref<boolean>;
  connectPrefill: Ref<ConnectPrefill>;
  enterSettings: (category?: SettingsCategory) => void;
  openTagFilter: (color: import('../useItemTags.js').TagColor) => Promise<void>;
  writeLocationHash: () => void;
  applyLocationHash: () => Promise<void>;
  isApplyingHash: () => boolean;
}) {
  const {
    platform,
    dav,
    servers,
    serverConnect,
    dialogs,
    toast,
    autoTried,
    sessionRestoring,
    connectPrefill,
    enterSettings,
    openTagFilter,
    writeLocationHash,
    applyLocationHash,
    isApplyingHash,
  } = opts;

  onMounted(() => {
    void (async () => {
      if (autoTried.value || dav.session.value) {
        sessionRestoring.value = false;
        document.documentElement.classList.remove('wd-booting');
        return;
      }
      autoTried.value = true;

      const w = window as Window & {
        __wd?: {
          confirm: typeof dialogs.confirm;
          prompt: typeof dialogs.prompt;
          pickAction: typeof dialogs.pickAction;
          toast: {
            show: typeof toast.show;
            error: typeof toast.error;
            warning: typeof toast.warning;
            question: typeof toast.question;
            hide: typeof toast.hide;
          };
        };
      };
      w.__wd = {
        confirm: dialogs.confirm,
        prompt: dialogs.prompt,
        pickAction: dialogs.pickAction,
        toast: {
          show: toast.show,
          error: toast.error,
          warning: toast.warning,
          question: toast.question,
          hide: toast.hide,
        },
      };

      try {
        const hashTarget = parseLocationHash(
          window.location.hash,
          servers.servers.value,
        );
        const bootPath =
          hashTarget?.tag || hashTarget?.settings ? '/' : hashTarget?.path;

        const finishBootHash = async () => {
          if (hashTarget?.settings) {
            enterSettings(hashTarget.settings);
            return;
          }
          if (hashTarget?.tag && dav.session.value) {
            await openTagFilter(hashTarget.tag);
          }
        };

        const rawUrl = platform.config.davBaseUrl?.trim();
        const url = rawUrl ? resolveDavBaseUrl(rawUrl) : '';
        const davUser = platform.config.davUser?.trim() || '';
        const davPassword = platform.config.davPassword ?? '';
        const locked = !!platform.config.builtinLocked && !!url;
        const defaultLabel = t('ConnectTitle');

        if (url && locked) {
          const existing = servers.servers.value.find((s) => s.id === BUILTIN_SERVER_ID);
          const storedPw = existing ? await servers.getPassword(BUILTIN_SERVER_ID) : '';
          // Config credentials seed / override when set; empty config keeps saved login.
          const user = davUser || existing?.user || '';
          const password = davPassword || storedPw || '';
          const host = hostLabel(url);
          const label =
            existing?.label?.trim() && existing.label !== host
              ? existing.label
              : defaultLabel;
          await servers.upsert({
            id: BUILTIN_SERVER_ID,
            url,
            user,
            password,
            label,
            locked: true,
          });
          connectPrefill.value = { url, user, label };
        }

        if (url && platform.config.autoConnect) {
          const builtin = locked
            ? servers.servers.value.find((s) => s.id === BUILTIN_SERVER_ID)
            : null;
          const user = davUser || builtin?.user || '';
          const label = builtin?.label || (locked ? defaultLabel : hostLabel(url));
          connectPrefill.value = {
            url,
            user,
            label,
          };
          const password =
            davPassword ||
            (locked ? await servers.getPassword(BUILTIN_SERVER_ID) : '');
          await serverConnect.onConnect(
            {
              id: locked ? BUILTIN_SERVER_ID : undefined,
              url,
              username: user,
              password,
              label,
            },
            {
              silent: true,
              path: bootPath,
            },
          );
          if (locked) {
            await servers.upsert({
              id: BUILTIN_SERVER_ID,
              url,
              user,
              password,
              label,
              locked: true,
            });
          }
          await finishBootHash();
          return;
        }

        if (hashTarget?.host) {
          const rec = findServerByHost(servers.servers.value, hashTarget.host);
          if (rec) {
            await serverConnect.onActivateServer(rec.id, {
              silent: true,
              path: hashTarget.path,
            });
            await finishBootHash();
            return;
          }
        }

        const id = servers.activeId.value;
        if (id) {
          await serverConnect.onActivateServer(id, {
            silent: true,
            path: bootPath,
          });
        }
        await finishBootHash();
      } finally {
        await nextTick();
        sessionRestoring.value = false;
        document.documentElement.classList.remove('wd-booting');
        writeLocationHash();
        window.addEventListener('hashchange', () => {
          if (isApplyingHash()) return;
          void applyLocationHash();
        });
      }
    })();
  });
}
