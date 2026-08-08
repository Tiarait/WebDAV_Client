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
  davMountPathname,
  findServerByHost,
  parseLocationHash,
} from '../locationHash.js';
import type { SettingsCategory } from '../../browser/settingsCategories.js';
import { t } from '../../i18n/index.js';
import { readHostUserName } from '../hostUser.js';

type Dav = ReturnType<typeof useDavSession>;
type Servers = ReturnType<typeof useServersRegistry>;
type ServerConnect = ReturnType<typeof useServerConnect>;

function endBootSplash() {
  document.documentElement.classList.remove('wd-booting');
  document.getElementById('wd-boot')?.remove();
}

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
  writeLocationHash: (mode?: 'push' | 'replace') => void;
  applyLocationHash: () => Promise<void>;
  isApplyingHash: () => boolean;
  normalizeLocationForMount: () => boolean;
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
    normalizeLocationForMount,
  } = opts;

  onMounted(() => {
    void (async () => {
      // Read once so TS does not narrow `dav.session` to null for the rest of boot
      // (session is assigned later after await connect).
      const hadSession = dav.session.value != null;
      if (autoTried.value || hadSession) {
        sessionRestoring.value = false;
        endBootSplash();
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
        // Config is known here — strip mount echoes (`#/webdav`) and pin
        // pathname to the DAV mount (`/webdav/#/…`) before connect.
        normalizeLocationForMount();

        const mount = davMountPathname(platform.config.davBaseUrl);
        const hashTarget = parseLocationHash(
          window.location.hash,
          servers.servers.value,
          { davMount: mount },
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
        const hostUser = readHostUserName();
        if (hostUser) platform.config.davUser = hostUser;
        const davUser = hostUser || platform.config.davUser?.trim() || '';
        const davPassword = platform.config.davPassword ?? '';
        const locked = !!platform.config.builtinLocked && !!url;
        const brandName = platform.config.appName?.trim() || t('ConnectTitle');
        const defaultLabel = brandName;

        if (url && locked) {
          const existing = servers.servers.value.find((s) => s.id === BUILTIN_SERVER_ID);
          const storedPw = existing ? await servers.getPassword(BUILTIN_SERVER_ID) : '';
          // Config credentials seed / override when set; empty config keeps saved login.
          // Host userName wins over a stale localStorage "anonymous".
          const user = davUser || existing?.user || '';
          const password = davPassword || storedPw || '';
          const host = hostLabel(url);
          const existingLabel = existing?.label?.trim() || '';
          // Prefer host brand (PRO / FS) over stale embed default labels.
          const staleLabel =
            !existingLabel ||
            existingLabel === host ||
            existingLabel === t('ConnectTitle') ||
            /^WebDAV FS( PRO)?$/i.test(existingLabel);
          const label = staleLabel ? defaultLabel : existingLabel;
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

        // `#/other-host/path` must win over auto-connect to this page's DAV —
        // otherwise we open the path on the wrong server and rewrite the hash
        // to a short `#/path` (same-origin), dropping the deep-link host.
        const hashOtherHost = (() => {
          if (!hashTarget?.host || !url) return hashTarget?.host || null;
          const autoHost = hostLabel(url);
          return hashTarget.host.toLowerCase() === autoHost.toLowerCase()
            ? null
            : hashTarget.host;
        })();

        if (hashOtherHost) {
          const rec = findServerByHost(servers.servers.value, hashOtherHost);
          if (rec) {
            await serverConnect.onActivateServer(rec.id, {
              silent: true,
              path: hashTarget?.path || '/',
              openSettingsOnFail: false,
            });
            await finishBootHash();
            return;
          }
          // Unknown host in hash: keep URL + prefill, don't land path on builtin.
          connectPrefill.value = {
            url: `http://${hashOtherHost}/`,
            user: '',
            label: hashOtherHost,
          };
          await finishBootHash();
          return;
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
            const connectedUser =
              dav.session.value?.username || davUser || user;
            await servers.upsert({
              id: BUILTIN_SERVER_ID,
              url,
              user: connectedUser,
              password,
              label,
              locked: true,
            });
          }
          await finishBootHash();
          return;
        }

        const id = servers.activeId.value;
        if (id) {
          await serverConnect.onActivateServer(id, {
            silent: true,
            path: bootPath,
            openSettingsOnFail: false,
          });
        }
        await finishBootHash();
      } finally {
        await nextTick();
        sessionRestoring.value = false;
        endBootSplash();
        writeLocationHash('replace');
        // pushState navigations: Back/Forward → popstate (+ often hashchange).
        // Coalesce so we do not apply the same hash twice in one tick.
        let applyQueued = false;
        const onHistoryNav = () => {
          if (isApplyingHash() || applyQueued) return;
          applyQueued = true;
          queueMicrotask(() => {
            applyQueued = false;
            if (isApplyingHash()) return;
            void applyLocationHash();
          });
        };
        window.addEventListener('popstate', onHistoryNav);
        window.addEventListener('hashchange', onHistoryNav);
      }
    })();
  });
}
