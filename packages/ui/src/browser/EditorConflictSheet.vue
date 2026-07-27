<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { diffStats, lineDiff, type DiffLine } from '../editor/lineDiff.js';
import { t, useI18n } from '../i18n/index.js';

export interface EditorConflictPayload {
  yours: string;
  theirs: string;
  theirsEtag: string | null;
  path: string;
  name: string;
}

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  conflict: EditorConflictPayload | null;
  theme?: 'light' | 'dark';
}>();

const emit = defineEmits<{
  cancel: [];
  overwrite: [];
  server: [];
}>();

const dialogRef = ref<HTMLDialogElement | null>(null);

const lines = computed<DiffLine[]>(() => {
  if (!props.conflict) return [];
  return lineDiff(props.conflict.yours, props.conflict.theirs);
});

const stats = computed(() => diffStats(lines.value));

const title = computed(
  () => props.conflict?.name || t('DavErrPreconditionFailed'),
);

watch(
  () => [props.open, props.conflict] as const,
  async ([isOpen]) => {
    await nextTick();
    await new Promise<void>((r) => {
      window.setTimeout(r, 0);
    });
    const el = dialogRef.value;
    if (!el) return;
    if (isOpen && props.conflict) {
      try {
        if (!el.open) el.showModal();
      } catch (err) {
        console.error('[EditorConflictSheet] showModal failed', err);
      }
    } else if (el.open) {
      el.close();
    }
  },
);

onUnmounted(() => {
  try {
    dialogRef.value?.close();
  } catch {
    /* ignore */
  }
});
</script>

<template>
  <dialog
    v-if="open && conflict"
    ref="dialogRef"
    class="wd-modal editor-conflict-dialog"
    :data-i18n="locale"
    :data-theme="theme"
    @cancel.prevent="emit('cancel')"
  >
    <form class="wd-dialog editor-conflict" @submit.prevent>
      <header class="dlg-header">
        <div class="dlg-header-title">
          <span class="dlg-icon icon lg" data-icon="warning" aria-hidden="true" />
          <h3>{{ t('DavErrPreconditionFailed') }}</h3>
        </div>
        <button
          type="button"
          class="dlg-close"
          :aria-label="t('Close')"
          @click="emit('cancel')"
        >
          <span class="icon md" data-icon="close" />
        </button>
      </header>

      <p class="editor-conflict-msg">
        {{ t('DavErrPreconditionFailedDetail') }}
      </p>
      <p class="editor-conflict-meta">
        <span class="preview-filename" :title="conflict.path">{{ title }}</span>
        <span class="editor-conflict-stats">
          <span class="is-del">−{{ stats.removed }}</span>
          <span class="is-add">+{{ stats.added }}</span>
        </span>
      </p>

      <div class="editor-conflict-legend">
        <span class="is-del">{{ t('Your version') }}</span>
        <span class="is-add">{{ t('Server version') }}</span>
      </div>

      <div class="editor-conflict-diff" role="region" :aria-label="t('Diff')">
        <div
          v-for="(line, i) in lines"
          :key="i"
          class="editor-conflict-line"
          :data-op="line.op"
        >
          <span class="editor-conflict-gutter">{{
            line.op === 'add' ? '+' : line.op === 'del' ? '−' : ' '
          }}</span>
          <code>{{ line.text || ' ' }}</code>
        </div>
      </div>

      <footer class="dlg-actions editor-conflict-actions">
        <button type="button" class="btn ghost" @click="emit('cancel')">
          {{ t('Keep editing') }}
        </button>
        <button type="button" class="btn" @click="emit('server')">
          {{ t('Use server version') }}
        </button>
        <button type="button" class="btn primary" @click="emit('overwrite')">
          {{ t('Overwrite') }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.editor-conflict-dialog {
  width: min(920px, calc(100vw - 24px));
  max-width: none;
}
.editor-conflict {
  display: flex;
  flex-direction: column;
  max-height: min(86vh, 820px);
  gap: 0;
}
.editor-conflict-msg {
  margin: 0;
  padding: 0 18px 8px;
  opacity: 0.85;
  font-size: 0.92rem;
  line-height: 1.45;
}
.editor-conflict-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0;
  padding: 0 18px 8px;
  min-width: 0;
}
.editor-conflict-stats {
  display: flex;
  gap: 10px;
  font-variant-numeric: tabular-nums;
  font-size: 0.82rem;
  font-weight: 600;
  flex-shrink: 0;
}
.editor-conflict-stats .is-del {
  color: #e11d48;
}
.editor-conflict-stats .is-add {
  color: #16a34a;
}
.editor-conflict-legend {
  display: flex;
  gap: 14px;
  padding: 0 18px 8px;
  font-size: 0.75rem;
  opacity: 0.7;
}
.editor-conflict-legend .is-del::before,
.editor-conflict-legend .is-add::before {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  margin-inline-end: 6px;
  vertical-align: middle;
}
.editor-conflict-legend .is-del::before {
  background: color-mix(in srgb, #e11d48 55%, transparent);
}
.editor-conflict-legend .is-add::before {
  background: color-mix(in srgb, #16a34a 55%, transparent);
}
.editor-conflict-diff {
  flex: 1;
  min-height: 180px;
  max-height: 52vh;
  overflow: auto;
  margin: 0 12px;
  border: 1px solid color-mix(in srgb, var(--fg-color) 12%, transparent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--g1-color) 92%, transparent);
  font: 12.5px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  text-align: left;
}
.editor-conflict-line {
  display: grid;
  grid-template-columns: 1.5rem 1fr;
  padding: 0 8px;
  white-space: pre-wrap;
  word-break: break-word;
}
.editor-conflict-line[data-op='del'] {
  background: color-mix(in srgb, #e11d48 14%, transparent);
}
.editor-conflict-line[data-op='add'] {
  background: color-mix(in srgb, #16a34a 14%, transparent);
}
.editor-conflict-gutter {
  opacity: 0.65;
  user-select: none;
}
.editor-conflict-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px 16px;
}
@media (max-width: 640px) {
  .editor-conflict-dialog {
    width: calc(100vw - 12px);
  }
  .editor-conflict-actions {
    flex-direction: column-reverse;
  }
  .editor-conflict-actions .btn {
    width: 100%;
  }
}
</style>
