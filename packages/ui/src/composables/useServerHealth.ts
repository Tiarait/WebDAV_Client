import { computed, onUnmounted, reactive, watch, type Ref } from 'vue';
import type { DavClient } from '@webdav-client/core';
import { formatDateTime } from '../format.js';
import { t } from '../i18n/index.js';
import type { useDialogs } from './useDialogs.js';
import type { useToast } from './useToast.js';

export type ServerHealthStatus = 'idle' | 'online' | 'degraded' | 'offline';

export type ServerHealthTarget = {
  /** Stable registry / connection id (dedupe key). */
  id: string;
  label: string;
  colorHex: string | null;
  client: DavClient;
};

export type ServerHealthEntry = {
  id: string;
  label: string;
  colorHex: string | null;
  status: ServerHealthStatus;
  title: string;
  checking: boolean;
};

/** Healthy cadence — light HEAD; 15s is enough without spamming logs/battery. */
const INTERVAL_OK_MS = 15_000;
/** While yellow/red — probe faster until we recover or confirm offline. */
const INTERVAL_BAD_MS = 3_000;
const FAIL_TO_DEGRADED = 2;
/** Consecutive misses before we are sure → red + (maybe) dialog. */
const FAIL_TO_OFFLINE = 5;
/** Cap how long the browser waits on a hung probe. */
const PROBE_TIMEOUT_MS = 4_000;
/** Must be down this long (while tab visible) before a modal. */
const MIN_OFFLINE_MS_BEFORE_DIALOG = 15_000;
/** Don't repeat the offline modal for the same server within this window. */
const DIALOG_COOLDOWN_MS = 30 * 60_000;

function withTimeout(signal: AbortSignal, ms: number): AbortController {
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ac.abort(), ms);
  ac.signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    },
    { once: true },
  );
  return ac;
}

/**
 * True when the endpoint answered in a usable way.
 * No response / timeout / 404 (and 410) = down.
 * Auth errors and method-not-allowed still mean the host is reachable.
 */
function isReachableStatus(status: number): boolean {
  if (!Number.isFinite(status) || status <= 0) return false;
  if (status === 404 || status === 410) return false;
  if (status === 502 || status === 503 || status === 504) return false;
  return true;
}

type ProbeResult = 'ok' | 'fail' | 'aborted';

async function probeReachable(
  client: DavClient,
  signal: AbortSignal,
): Promise<ProbeResult> {
  if (signal.aborted) return 'aborted';
  const timed = withTimeout(signal, PROBE_TIMEOUT_MS);
  try {
    let res = await client.request('HEAD', '/', {
      signal: timed.signal,
      cache: 'no-store',
    });
    if (signal.aborted || timed.signal.aborted) return 'aborted';
    if (res.status === 405 || res.status === 501) {
      res = await client.options('/', timed.signal);
      if (signal.aborted || timed.signal.aborted) return 'aborted';
    }
    return isReachableStatus(res.status) ? 'ok' : 'fail';
  } catch {
    if (signal.aborted) return 'aborted';
    return 'fail';
  } finally {
    timed.abort();
  }
}

/** Reactive UI state only — DavClient stays in a plain Map (not proxied). */
type TargetState = {
  status: ServerHealthStatus;
  failCount: number;
  lastOkAt: number | null;
  offlineSince: number | null;
  checking: boolean;
  warnedOffline: boolean;
  lastDialogAt: number | null;
  label: string;
  colorHex: string | null;
};

type TargetHandles = {
  probeGen: number;
  timer: ReturnType<typeof setTimeout> | null;
  notifyTimer: ReturnType<typeof setTimeout> | null;
  abort: AbortController | null;
  client: DavClient;
};

function entryTitle(st: TargetState): string {
  const name = st.label;
  switch (st.status) {
    case 'online':
      return st.lastOkAt
        ? t('%s · online · checked %s', name, formatDateTime(new Date(st.lastOkAt)))
        : t('%s · online', name);
    case 'degraded':
      return t('%s · not responding…', name);
    case 'offline':
      return st.offlineSince
        ? t('%s · offline since %s', name, formatDateTime(new Date(st.offlineSince)))
        : t('%s · offline', name);
    default:
      return name;
  }
}

/**
 * Reachability probes for every distinct server currently open in the UI
 * (primary pane + dual-pane secondary when different).
 */
export function useServerHealth(opts: {
  targets: () => ServerHealthTarget[];
  dialogs: ReturnType<typeof useDialogs>;
  toast?: ReturnType<typeof useToast>;
  enabled: Ref<boolean> | (() => boolean);
}) {
  const states = reactive(new Map<string, TargetState>());
  const handles = new Map<string, TargetHandles>();
  /** Serialize offline dialogs so dual-pane outages don't stack oddly. */
  let dialogChain: Promise<void> = Promise.resolve();

  const enabled = computed(() =>
    typeof opts.enabled === 'function' ? opts.enabled() : opts.enabled.value,
  );

  const entries = computed<ServerHealthEntry[]>(() => {
    const out: ServerHealthEntry[] = [];
    for (const [id, st] of states) {
      if (st.status === 'idle') continue;
      out.push({
        id,
        label: st.label,
        colorHex: st.colorHex,
        status: st.status,
        title: entryTitle(st),
        checking: st.checking,
      });
    }
    return out;
  });

  const visible = computed(() => enabled.value && entries.value.length > 0);

  /** Worst status across monitored servers (for any future chrome). */
  const status = computed<ServerHealthStatus>(() => {
    let worst: ServerHealthStatus = 'idle';
    for (const e of entries.value) {
      if (e.status === 'offline') return 'offline';
      if (e.status === 'degraded') worst = 'degraded';
      else if (e.status === 'online' && worst === 'idle') worst = 'online';
    }
    return worst;
  });

  function isTabHidden() {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }

  function clearTimer(h: TargetHandles) {
    if (h.timer) {
      clearTimeout(h.timer);
      h.timer = null;
    }
  }

  function clearNotifyTimer(h: TargetHandles) {
    if (h.notifyTimer) {
      clearTimeout(h.notifyTimer);
      h.notifyTimer = null;
    }
  }

  /** Drop in-flight failure episode — tab hidden or fresh resume. */
  function resetFailureEpisode(st: TargetState) {
    st.failCount = 0;
    st.offlineSince = null;
    if (st.status === 'degraded' || st.status === 'offline') {
      st.status = st.lastOkAt ? 'online' : 'idle';
    }
  }

  function stopProbe(h: TargetHandles, st?: TargetState) {
    h.abort?.abort();
    h.abort = null;
    h.probeGen += 1;
    if (st) st.checking = false;
  }

  function disposeTarget(id: string) {
    const h = handles.get(id);
    const st = states.get(id);
    if (h) {
      clearTimer(h);
      clearNotifyTimer(h);
      stopProbe(h, st);
      handles.delete(id);
    }
    states.delete(id);
  }

  function resetAll() {
    for (const id of [...states.keys()]) disposeTarget(id);
  }

  function schedule(id: string, ms: number) {
    const h = handles.get(id);
    if (!h || !enabled.value || !states.has(id)) return;
    if (isTabHidden()) return;
    clearTimer(h);
    h.timer = setTimeout(() => {
      h.timer = null;
      void tick(id);
    }, ms);
  }

  function notifyOffline(id: string) {
    const st = states.get(id);
    const h = handles.get(id);
    if (!st || !h || st.warnedOffline || st.status !== 'offline' || isTabHidden()) return;

    const downMs = st.offlineSince ? Date.now() - st.offlineSince : 0;
    if (downMs < MIN_OFFLINE_MS_BEFORE_DIALOG) {
      clearNotifyTimer(h);
      h.notifyTimer = setTimeout(() => {
        h.notifyTimer = null;
        maybeNotifyOffline(id);
      }, MIN_OFFLINE_MS_BEFORE_DIALOG - downMs);
      return;
    }
    if (st.lastDialogAt && Date.now() - st.lastDialogAt < DIALOG_COOLDOWN_MS) return;

    st.warnedOffline = true;
    st.lastDialogAt = Date.now();
    const label = st.label;
    const when = st.offlineSince
      ? formatDateTime(new Date(st.offlineSince))
      : formatDateTime(new Date());
    dialogChain = dialogChain.then(async () => {
      const cur = states.get(id);
      if (!cur || cur.status !== 'offline') return;
      await opts.dialogs.confirm(
        t(
          '“%s” stopped responding around %s. Transfers and browsing may fail until it comes back.',
          label,
          when,
        ),
        {
          title: t('“%s” is offline', label),
          okLabel: t('OK'),
          cancelLabel: t('Dismiss'),
          icon: 'warning',
        },
      );
    });
  }

  function maybeNotifyOffline(id: string) {
    notifyOffline(id);
  }

  async function tick(id: string) {
    const st = states.get(id);
    const h = handles.get(id);
    if (!st || !h || !enabled.value) return;
    if (isTabHidden()) return;
    if (st.checking) {
      schedule(id, INTERVAL_BAD_MS);
      return;
    }

    const gen = ++h.probeGen;
    st.checking = true;
    h.abort = new AbortController();
    const result = await probeReachable(h.client, h.abort.signal);
    const stale = gen !== h.probeGen || !states.has(id);

    if (stale || !enabled.value) {
      if (!stale) {
        st.checking = false;
        h.abort = null;
      }
      return;
    }

    st.checking = false;
    h.abort = null;

    if (result === 'aborted') return;

    if (result === 'ok') {
      const wasBad = st.status === 'offline' || st.status === 'degraded';
      const hadWarned = st.warnedOffline;
      st.failCount = 0;
      st.lastOkAt = Date.now();
      st.offlineSince = null;
      st.status = 'online';
      clearNotifyTimer(h);
      if (wasBad && hadWarned) {
        opts.toast?.show(t('“%s” is back online', st.label), 'info');
      }
      st.warnedOffline = false;
      schedule(id, INTERVAL_OK_MS);
      return;
    }

    st.failCount += 1;
    if (!st.offlineSince) st.offlineSince = Date.now();
    if (st.failCount >= FAIL_TO_OFFLINE) {
      if (st.status !== 'offline') {
        st.status = 'offline';
        maybeNotifyOffline(id);
      }
    } else if (st.failCount >= FAIL_TO_DEGRADED) {
      st.status = 'degraded';
      clearNotifyTimer(h);
    }
    schedule(id, INTERVAL_BAD_MS);
  }

  function forceCheck(id?: string) {
    if (id) {
      const h = handles.get(id);
      const st = states.get(id);
      if (!h || !st) return;
      clearTimer(h);
      clearNotifyTimer(h);
      stopProbe(h, st);
      void tick(id);
      return;
    }
    for (const tid of [...states.keys()]) forceCheck(tid);
  }

  function syncTargets(list: ServerHealthTarget[]) {
    const nextIds = new Set(list.map((t) => t.id));
    for (const id of [...states.keys()]) {
      if (!nextIds.has(id)) disposeTarget(id);
    }
    for (const target of list) {
      const st = states.get(target.id);
      const h = handles.get(target.id);
      if (st && h) {
        st.label = target.label;
        st.colorHex = target.colorHex;
        if (h.client !== target.client) {
          clearTimer(h);
          clearNotifyTimer(h);
          stopProbe(h, st);
          h.client = target.client;
          st.failCount = 0;
          st.offlineSince = null;
          st.warnedOffline = false;
          st.lastDialogAt = null;
          st.status = 'online';
          st.lastOkAt = Date.now();
          schedule(target.id, 400);
        }
        continue;
      }
      states.set(target.id, {
        status: 'online',
        failCount: 0,
        lastOkAt: Date.now(),
        offlineSince: null,
        checking: false,
        warnedOffline: false,
        lastDialogAt: null,
        label: target.label,
        colorHex: target.colorHex,
      });
      handles.set(target.id, {
        probeGen: 0,
        timer: null,
        notifyTimer: null,
        abort: null,
        client: target.client,
      });
      schedule(target.id, 400);
    }
  }

  watch(
    () => {
      if (!enabled.value) return [] as ServerHealthTarget[];
      return opts.targets();
    },
    (list) => {
      if (!enabled.value) {
        resetAll();
        return;
      }
      syncTargets(list);
    },
    { immediate: true, flush: 'post' },
  );

  watch(enabled, (on) => {
    if (!on) resetAll();
    else syncTargets(opts.targets());
  });

  function onVisibility() {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      for (const [id, h] of handles) {
        clearTimer(h);
        clearNotifyTimer(h);
        stopProbe(h, states.get(id));
        const st = states.get(id);
        if (st) resetFailureEpisode(st);
      }
      return;
    }
    for (const st of states.values()) resetFailureEpisode(st);
    if (enabled.value) forceCheck();
  }

  function onBrowserOnline() {
    if (enabled.value && !isTabHidden()) forceCheck();
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onBrowserOnline);
  }

  onUnmounted(() => {
    resetAll();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onBrowserOnline);
    }
  });

  return {
    entries,
    visible,
    status,
    forceCheck,
  };
}

export type ServerHealth = ReturnType<typeof useServerHealth>;
