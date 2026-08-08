<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { formatBytes } from '../format.js';
import { t } from '../i18n/index.js';
import {
  etaSeconds,
  formatEta,
  isTransferActiveStatus,
  isTransferFinishedStatus,
  type TransferDirection,
  type TransferFilter,
} from '../dav/transferUi.js';
import type { DownloadRow } from '../composables/useDownloadQueue.js';
import type { UploadRow } from '../composables/useUploadQueue.js';
import type { CrossServerRow } from '../composables/useCrossServerQueue.js';
import { useTransferDockLayout } from '../composables/useTransferDockLayout.js';
import { createBackdropPressGuard } from './dismissOutside.js';

export type DockUploadRow = UploadRow;
export type DockDownloadRow = DownloadRow;
export type DockXferRow = CrossServerRow;

interface DockItem {
  id: string;
  kind: TransferDirection;
  name: string;
  subPath?: string;
  status: string;
  progress: number;
  error?: string;
  size?: number;
  startedAt?: number;
  xferMode?: CrossServerRow['mode'];
  destFolder?: string;
  destServerId?: string | null;
}

const props = defineProps<{
  uploadVisible: boolean;
  downloadVisible: boolean;
  xferVisible?: boolean;
  uploadRows: DockUploadRow[];
  downloadRows: DockDownloadRow[];
  xferRows?: DockXferRow[];
  uploadCanceling: boolean;
  downloadCanceling: boolean;
  xferCanceling?: boolean;
  showUploadPicker?: boolean;
  /** OS file drag hovering the window — force expanded (state 1) with blur. */
  osDropHover?: boolean;
  /** Dual-pane layout — lift mini/panel above pane status strips. */
  dualPane?: boolean;
  /** Bumped when toolbar Upload asks to open fully expanded on Transfers. */
  expandRequest?: number;
}>();

const emit = defineEmits<{
  close: [];
  cancelAll: [];
  clearFinished: [];
  pickFiles: [];
  pickFolder: [];
  cancelOne: [payload: { kind: TransferDirection; id: string }];
  removeOne: [payload: { kind: TransferDirection; id: string }];
  retry: [payload: { kind: TransferDirection; id: string }];
  showError: [payload: { kind: TransferDirection; id: string; error: string }];
  openDest: [payload: { destFolder: string; destServerId?: string | null }];
}>();

const filter = ref<TransferFilter>('active');
const nowTick = ref(Date.now());

let tickTimer: ReturnType<typeof setInterval> | null = null;

const visible = computed(
  () =>
    props.uploadVisible ||
    props.downloadVisible ||
    !!props.xferVisible ||
    !!props.osDropHover,
);

const items = computed<DockItem[]>(() => {
  const up: DockItem[] = props.uploadRows.map((r) => ({
    id: r.id,
    kind: 'upload',
    name: r.name,
    subPath: r.subPath || undefined,
    status: r.status,
    progress: r.progress,
    error: r.error,
    size: r.size,
    startedAt: r.startedAt,
    destFolder: r.destFolder,
    destServerId: r.destServerId,
  }));
  const down: DockItem[] = props.downloadRows.map((r) => ({
    id: r.id,
    kind: 'download',
    name: r.name,
    status: r.status,
    progress: r.progress,
    error: r.error,
    startedAt: r.startedAt,
  }));
  const xfer: DockItem[] = (props.xferRows || []).map((r) => ({
    id: r.id,
    kind: 'xfer',
    name: r.name,
    subPath: r.subPath || undefined,
    status: r.status,
    progress: r.progress,
    error: r.error,
    size: r.size,
    startedAt: r.startedAt,
    xferMode: r.mode,
    destFolder: r.mode === 'delete' ? undefined : r.destFolder,
    destServerId: r.mode === 'delete' ? undefined : r.destServerId,
  }));
  return [...up, ...down, ...xfer];
});

const activeItems = computed(() => items.value.filter((i) => isTransferActiveStatus(i.status)));
const finishedItems = computed(() =>
  items.value.filter((i) => isTransferFinishedStatus(i.status)),
);
const filteredItems = computed(() =>
  filter.value === 'active' ? activeItems.value : finishedItems.value,
);
const hasActive = computed(() => activeItems.value.length > 0);
const hasFinished = computed(() => finishedItems.value.length > 0);
const canceling = computed(
  () => props.uploadCanceling || props.downloadCanceling || !!props.xferCanceling,
);

const {
  mode,
  boxStyle,
  interacting,
  setMode,
  onHeaderPointerDown,
  onMiniPointerDown,
  onResizePointerDown,
} = useTransferDockLayout({
  osDropHover: () => !!props.osDropHover,
  expandRequest: () => props.expandRequest ?? 0,
  dualPane: () => !!props.dualPane,
  visible,
  hasActive,
  hasFinished,
  filter,
});

const uploadActive = computed(
  () => activeItems.value.filter((i) => i.kind === 'upload').length,
);
const downloadActive = computed(
  () => activeItems.value.filter((i) => i.kind === 'download').length,
);
const xferActive = computed(
  () => activeItems.value.filter((i) => i.kind === 'xfer').length,
);

const overallProgress = computed(() => {
  if (!activeItems.value.length) {
    return finishedItems.value.some((i) => i.status === 'done') ? 100 : 0;
  }
  return Math.round(
    activeItems.value.reduce((s, i) => s + i.progress, 0) / activeItems.value.length,
  );
});

const overallEta = computed(() => {
  const act = activeItems.value;
  if (!act.length) return '';
  const etas = act
    .map((i) => etaSeconds(i.progress, i.startedAt, nowTick.value))
    .filter((n): n is number => n != null);
  if (!etas.length) return '';
  return formatEta(Math.max(...etas), t);
});

const summaryLine = computed(() => {
  const parts: string[] = [];
  if (uploadActive.value) {
    parts.push(
      uploadActive.value === 1
        ? t('1 uploading')
        : t('%d uploading', uploadActive.value),
    );
  }
  if (downloadActive.value) {
    parts.push(
      downloadActive.value === 1
        ? t('1 downloading')
        : t('%d downloading', downloadActive.value),
    );
  }
  if (xferActive.value) {
    parts.push(
      xferActive.value === 1
        ? t('1 transferring')
        : t('%d transferring', xferActive.value),
    );
  }
  if (parts.length) return parts.join(' · ');
  if (finishedItems.value.some((i) => i.status === 'failed')) {
    return t('Transfers finished with errors');
  }
  // “All transfers finished” only on the mini bar — panel/expanded already list rows.
  if (finishedItems.value.length && mode.value === 'mini') {
    return t('All transfers finished');
  }
  if (props.osDropHover) return t('Drop files to upload');
  return t('No transfers in progress');
});

watch(
  [visible, hasActive],
  ([vis, active]) => {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (vis && active) {
      tickTimer = setInterval(() => {
        nowTick.value = Date.now();
      }, 1000);
    }
  },
  { immediate: true },
);

onUnmounted(() => {
  if (tickTimer) clearInterval(tickTimer);
});

function statusLabel(status: string): string {
  switch (status) {
    case 'wait':
      return t('Queued');
    case 'uploading':
      return t('Uploading');
    case 'downloading':
      return t('Downloading');
    case 'copying':
      return t('Copying…');
    case 'deleting':
      return t('Deleting…');
    case 'saving':
      return t('Saving…');
    case 'done':
      return t('Done');
    case 'failed':
      return t('Failed');
    case 'canceled':
      return t('Canceled');
    default:
      return status;
  }
}

function rowMeta(item: DockItem): string {
  const bits: string[] = [];
  if (item.subPath) bits.push(item.subPath);
  if (item.size != null && item.size > 0) {
    if (isTransferActiveStatus(item.status) && item.progress > 0) {
      const done = Math.round((item.size * item.progress) / 100);
      bits.push(`${formatBytes(done)} / ${formatBytes(item.size)}`);
    } else {
      bits.push(formatBytes(item.size));
    }
  }
  if (isTransferActiveStatus(item.status) && item.progress > 0) {
    const eta = formatEta(etaSeconds(item.progress, item.startedAt, nowTick.value), t);
    if (eta) bits.push(eta);
  }
  if (item.status === 'failed' && item.error) bits.push(item.error);
  else if (!isTransferActiveStatus(item.status)) bits.push(statusLabel(item.status));
  return bits.filter(Boolean).join(' · ');
}

function onBackdropClick(e: MouseEvent) {
  if (!xferBackdropGuard.shouldDismiss(e)) return;
  // Leave fully expanded (state 1) → normal panel (state 2), keep transfers open.
  setMode('panel', { pinned: false });
}

const xferBackdropGuard = createBackdropPressGuard();

function toggleExpanded() {
  if (mode.value === 'expanded') setMode('panel', { pinned: false });
  else setMode('expanded', { pinned: true });
}

function onRowPrimary(item: DockItem) {
  if (isTransferActiveStatus(item.status)) {
    emit('cancelOne', { kind: item.kind, id: item.id });
    return;
  }
  if (item.status === 'failed' || item.status === 'canceled') {
    emit('retry', { kind: item.kind, id: item.id });
  }
}

function onRowRemove(item: DockItem) {
  emit('removeOne', { kind: item.kind, id: item.id });
}

function onRowClick(item: DockItem) {
  if (item.status === 'failed' && item.error) {
    emit('showError', { kind: item.kind, id: item.id, error: item.error });
    return;
  }
  if (
    item.status === 'done' &&
    item.kind !== 'download' &&
    item.destFolder
  ) {
    emit('openDest', {
      destFolder: item.destFolder,
      destServerId: item.destServerId,
    });
  }
}

function rowOpenable(item: DockItem): boolean {
  return (
    item.status === 'done' &&
    item.kind !== 'download' &&
    !!item.destFolder
  );
}
</script>

<template>
  <Teleport to="body">
    <Transition name="wd-xfer-backdrop">
      <div
        v-if="visible && mode === 'expanded'"
        class="wd-xfer-backdrop"
        @pointerdown="xferBackdropGuard.onPointerDown"
        @click="onBackdropClick"
      />
    </Transition>
    <Transition name="wd-xfer-shell">
      <div
        v-if="visible"
        class="wd-xfer"
        :class="[
          `mode-${mode}`,
          {
            'has-active': hasActive,
            'is-interacting': interacting,
          },
        ]"
        :style="boxStyle"
        role="region"
        :aria-label="t('Transfers')"
      >
        <template v-if="mode !== 'mini'">
          <div
            class="wd-xfer-resize wd-xfer-resize-w"
            title="Resize"
            @pointerdown="onResizePointerDown($event, { left: true })"
          />
          <div
            class="wd-xfer-resize wd-xfer-resize-s"
            title="Resize"
            @pointerdown="onResizePointerDown($event, { bottom: true })"
          />
          <div
            class="wd-xfer-resize wd-xfer-resize-sw"
            title="Resize"
            @pointerdown="onResizePointerDown($event, { left: true, bottom: true })"
          />
        </template>

        <Transition name="wd-xfer-face">
          <!-- Mini bar -->
          <button
            v-if="mode === 'mini'"
            key="mini"
            type="button"
            class="wd-xfer-mini"
            :class="{ 'has-active': hasActive }"
            @pointerdown="onMiniPointerDown"
          >
            <span
              class="wd-xfer-ring"
              aria-hidden="true"
              :style="{ '--pct': `${overallProgress}%` }"
            >
              <span class="wd-xfer-ring-pct">{{ overallProgress }}</span>
              <span v-if="activeItems.length" class="wd-xfer-mini-count">
                {{ activeItems.length > 99 ? '99+' : activeItems.length }}
              </span>
            </span>
            <span class="wd-xfer-mini-text">
              <strong>{{ summaryLine }}</strong>
              <span v-if="overallEta">~ {{ overallEta }}</span>
              <span v-else>{{ t('Tap to expand') }}</span>
            </span>
            <span class="wd-xfer-mini-chevron icon sm" data-icon="chevron-up" aria-hidden="true" />
          </button>

          <div v-else key="full" class="wd-xfer-face">
            <header class="wd-xfer-head" @pointerdown="onHeaderPointerDown">
              <div class="wd-xfer-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  class="wd-xfer-tab"
                  :class="{ active: filter === 'active' }"
                  :aria-selected="filter === 'active'"
                  @click="filter = 'active'"
                >
                  {{ t('Transfers') }}
                  <span v-if="activeItems.length" class="wd-xfer-badge">{{ activeItems.length }}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  class="wd-xfer-tab"
                  :class="{ active: filter === 'finished' }"
                  :aria-selected="filter === 'finished'"
                  :disabled="!!osDropHover"
                  @click="filter = 'finished'"
                >
                  {{ t('Completed') }}
                  <span v-if="finishedItems.length" class="wd-xfer-badge muted">{{ finishedItems.length }}</span>
                </button>
              </div>
              <div class="wd-xfer-head-actions">
                <button
                  type="button"
                  class="wd-xfer-icon-btn"
                  :aria-label="mode === 'expanded' ? t('Restore') : t('Expand')"
                  :title="mode === 'expanded' ? t('Restore') : t('Expand')"
                  @click="toggleExpanded"
                >
                  <span
                    class="icon md"
                    :data-icon="mode === 'expanded' ? 'collapse' : 'expand'"
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  class="wd-xfer-icon-btn"
                  :aria-label="t('Minimize')"
                  :title="t('Minimize')"
                  @click="setMode('mini')"
                >
                  <span class="icon md" data-icon="chevron-down" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="wd-xfer-icon-btn"
                  :aria-label="t('Close')"
                  :title="t('Close')"
                  @click="emit('close')"
                >
                  <span class="icon md" data-icon="close" aria-hidden="true" />
                </button>
              </div>
            </header>

            <div v-if="showUploadPicker && filter === 'active'" class="wd-xfer-picker">
              <button type="button" class="dlg-btn dlg-btn-secondary" @click="emit('pickFiles')">
                {{ t('Upload files') }}
              </button>
              <button type="button" class="dlg-btn dlg-btn-secondary" @click="emit('pickFolder')">
                {{ t('Upload folder') }}
              </button>
            </div>

            <div class="wd-xfer-list" :class="{ 'is-drop-target': !!osDropHover }">
              <div v-if="osDropHover" class="wd-xfer-drop-hint" aria-hidden="true">
                <span class="wd-xfer-kind" data-kind="upload">
                  <span class="icon" data-icon="upload" />
                </span>
                <strong>{{ t('Drop files to upload') }}</strong>
              </div>

              <div
                v-for="item in filteredItems"
                :key="`${item.kind}-${item.id}`"
                class="wd-xfer-row"
                :class="{ 'is-openable': rowOpenable(item) }"
                :data-kind="item.kind"
                :data-status="item.status"
                :title="rowOpenable(item) ? t('Open destination folder') : undefined"
                @click="onRowClick(item)"
              >
                <span class="wd-xfer-kind" :data-kind="item.kind" aria-hidden="true">
                  <span
                    class="icon"
                    :data-icon="
                      item.kind === 'upload'
                        ? 'upload'
                        : item.kind === 'xfer'
                          ? item.xferMode === 'delete'
                            ? 'delete'
                            : 'copy'
                          : 'download'
                    "
                  />
                </span>
                <div class="wd-xfer-main">
                  <div class="wd-xfer-name" :title="item.error || item.name">{{ item.name }}</div>
                  <div class="wd-xfer-meta">{{ rowMeta(item) }}</div>
                  <div
                    v-if="isTransferActiveStatus(item.status)"
                    class="wd-xfer-track"
                    role="progressbar"
                    :aria-valuenow="item.progress"
                    aria-valuemin="0"
                    aria-valuemax="100"
                  >
                    <div class="wd-xfer-bar" :style="{ width: `${item.progress}%` }" />
                  </div>
                </div>
                <div class="wd-xfer-side">
                  <span v-if="isTransferActiveStatus(item.status)" class="wd-xfer-pct">
                    {{ Math.round(item.progress) }}%
                  </span>
                  <span
                    v-else
                    class="wd-xfer-state"
                    :data-status="item.status"
                    :title="item.error || statusLabel(item.status)"
                  />
                  <button
                    v-if="isTransferActiveStatus(item.status)"
                    type="button"
                    class="wd-xfer-row-btn"
                    :aria-label="t('Cancel')"
                    :title="t('Cancel')"
                    @click.stop="onRowPrimary(item)"
                  >
                    <span class="icon sm" data-icon="close" aria-hidden="true" />
                  </button>
                  <button
                    v-else-if="item.status === 'failed' || item.status === 'canceled'"
                    type="button"
                    class="wd-xfer-row-btn"
                    :aria-label="t('Retry')"
                    :title="t('Retry')"
                    @click.stop="onRowPrimary(item)"
                  >
                    <span class="icon" data-icon="refresh" />
                  </button>
                  <button
                    v-if="isTransferFinishedStatus(item.status) || item.status === 'failed'"
                    type="button"
                    class="wd-xfer-row-btn"
                    :aria-label="t('Remove')"
                    :title="t('Remove')"
                    @click.stop="onRowRemove(item)"
                  >
                    <span class="icon" data-icon="delete" />
                  </button>
                </div>
              </div>

              <div v-if="!filteredItems.length && !osDropHover" class="wd-xfer-empty">
                {{
                  filter === 'active'
                    ? t('No transfers in progress')
                    : t('No finished transfers')
                }}
              </div>
            </div>

            <footer class="wd-xfer-foot">
              <div v-if="hasActive || overallEta" class="wd-xfer-foot-meta">
                <strong>{{ summaryLine }}</strong>
                <span v-if="overallEta">~ {{ overallEta }}</span>
              </div>
              <div class="wd-xfer-foot-actions">
                <button
                  v-if="hasFinished"
                  type="button"
                  class="dlg-btn dlg-btn-secondary"
                  @click="emit('clearFinished')"
                >
                  {{ t('Clear') }}
                </button>
                <button
                  v-if="hasActive"
                  type="button"
                  class="dlg-btn dlg-btn-danger"
                  :disabled="canceling"
                  @click="emit('cancelAll')"
                >
                  {{ t('Cancel all') }}
                </button>
                <button
                  v-else
                  type="button"
                  class="dlg-btn dlg-btn-primary"
                  @click="emit('close')"
                >
                  {{ t('Close') }}
                </button>
              </div>
            </footer>
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>
