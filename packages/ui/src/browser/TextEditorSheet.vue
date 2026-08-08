<script setup lang="ts">
import { ref } from 'vue';
import type { DavResource } from '@webdav-client/core';
import {
  cycleHeading,
  insertFencedCode,
  insertLink,
  prefixLines,
  wrapSelection,
} from '../editor/mdCommands.js';
import { t, useI18n } from '../i18n/index.js';
import { useTextEditorView } from '../composables/useTextEditorView.js';
import EditorToolbar from './EditorToolbar.vue';

const { locale } = useI18n();

const props = defineProps<{
  open: boolean;
  item: DavResource | null;
  text: string;
  dirty: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
  byteSize?: number;
  perfMode?: boolean;
  fromDraft?: boolean;
  theme?: 'light' | 'dark';
}>();

const emit = defineEmits<{
  close: [];
  save: [];
  reload: [];
  compare: [];
  'update:text': [value: string];
}>();

const dialogRef = ref<HTMLDialogElement | null>(null);
const hostRef = ref<HTMLElement | null>(null);

const {
  compactUi,
  title,
  isMarkdown,
  isHtml,
  isSvg,
  isJson,
  canPreview,
  perfMode,
  canFormatMarkup,
  formatMarkupLabel,
  paneMode,
  highlightOn,
  wrapOn,
  cursorLine,
  cursorCol,
  previewHtml,
  previewTruncated,
  htmlPreviewSrc,
  svgPreviewUrl,
  statusSizeLabel,
  outlineOpen,
  outlineItems,
  showCode,
  showPreview,
  langLabel,
  editorMounted,
  withView,
  requestSave,
  setPane,
  toggleHighlight,
  toggleWrap,
  openFind,
  openGotoLine,
  toggleOutline,
  jumpToOutline,
  formatJson,
  formatMarkupDoc,
  onKey,
} = useTextEditorView(props, emit, dialogRef, hostRef);

function onClose() {
  emit('close');
}
</script>

<template>
  <dialog
    v-if="open"
    ref="dialogRef"
    class="preview preview-editor-sheet"
    :class="{ 'is-compact': compactUi }"
    :data-i18n="locale"
    @cancel.prevent="onClose"
    @keydown="onKey"
  >
    <div class="preview-shell editor-shell">
      <header class="preview-header">
        <div class="preview-header-left">
          <button
            type="button"
            class="preview-header-btn"
            data-icon="close"
            :aria-label="t('Close')"
            @click="onClose"
          >
            <span class="icon md" data-icon="close" />
          </button>
        </div>
        <div class="preview-header-title">
          <span class="preview-filename" :title="title">{{ title }}</span>
          <span v-if="dirty" class="editor-dirty-badge">{{ t('Unsaved') }}</span>
          <span v-else-if="saving" class="editor-dirty-badge is-saving">{{ t('Saving…') }}</span>
          <span v-else-if="fromDraft" class="editor-dirty-badge is-draft">{{ t('Draft') }}</span>
        </div>
        <div class="preview-header-actions">
          <button
            type="button"
            class="preview-header-btn editor-save-btn"
            data-icon="check"
            :aria-label="t('Save')"
            :title="`${t('Save')} (⌘/Ctrl+S)`"
            :disabled="!dirty || saving || loading || !!error"
            @click="requestSave"
          >
            <span class="icon md" data-icon="check" />
          </button>
        </div>
      </header>

      <EditorToolbar
        v-if="(!loading || editorMounted) && !error"
        :pane-mode="paneMode"
        :can-preview="canPreview"
        :compact-ui="compactUi"
        :show-code="showCode"
        :highlight-on="highlightOn"
        :wrap-on="wrapOn"
        :perf-mode="perfMode"
        :is-markdown="isMarkdown"
        :is-json="isJson"
        :can-format-markup="canFormatMarkup"
        :format-markup-label="formatMarkupLabel"
        :outline-open="outlineOpen"
        :loading="loading"
        :saving="saving"
        @set-pane="setPane"
        @toggle-highlight="toggleHighlight"
        @toggle-wrap="toggleWrap"
        @open-find="openFind"
        @open-goto-line="openGotoLine"
        @toggle-outline="toggleOutline"
        @format-json="formatJson"
        @format-markup="formatMarkupDoc"
        @compare="emit('compare')"
        @md-heading="withView((v) => cycleHeading(v))"
        @md-bold="withView((v) => wrapSelection(v, '**'))"
        @md-italic="withView((v) => wrapSelection(v, '_'))"
        @md-code="withView((v) => wrapSelection(v, '`'))"
        @md-code-block="withView((v) => insertFencedCode(v))"
        @md-link="withView((v) => insertLink(v))"
        @md-bullet="withView((v) => prefixLines(v, '- '))"
        @md-quote="withView((v) => prefixLines(v, '> '))"
      />

      <div class="preview-body editor-body">
        <div v-if="loading && !editorMounted" class="preview-loading">{{ t('Loading…') }}</div>
        <div v-else-if="error" class="preview-error editor-error-block">
          <p>{{ error }}</p>
          <button type="button" class="editor-toggle-btn active" @click="emit('reload')">
            {{ t('Retry') }}
          </button>
        </div>
        <div
          v-else
          class="editor-work"
          :class="{
            'is-split': paneMode === 'split',
            'is-preview-only': paneMode === 'preview',
            'is-edit-only': paneMode === 'edit',
            'is-reloading': loading,
            'has-outline': outlineOpen && isMarkdown,
          }"
        >
          <aside
            v-if="outlineOpen && isMarkdown"
            class="editor-outline"
            :aria-label="t('Outline')"
          >
            <div class="editor-outline-head">{{ t('Outline') }}</div>
            <p v-if="!outlineItems.length" class="editor-outline-empty">
              {{ t('No headings') }}
            </p>
            <button
              v-for="(h, idx) in outlineItems"
              :key="`${h.line}-${idx}`"
              type="button"
              class="editor-outline-item"
              :data-level="h.level"
              :title="`L${h.line}`"
              @click="jumpToOutline(h)"
            >
              {{ h.text }}
            </button>
          </aside>
          <div v-show="showCode" class="editor-pane editor-code-pane">
            <div ref="hostRef" class="editor-cm-host" />
          </div>
          <div v-show="showPreview" class="editor-pane editor-preview-pane">
            <p v-if="previewTruncated" class="editor-preview-note">
              {{ t('Preview truncated for performance') }}
            </p>
            <div
              v-if="isMarkdown"
              class="editor-preview-output markdown-body"
              v-html="previewHtml"
            />
            <iframe
              v-else-if="isHtml"
              class="editor-html-frame"
              sandbox="allow-same-origin"
              :srcdoc="htmlPreviewSrc"
              :title="title"
            />
            <div v-else-if="isSvg" class="editor-svg-host">
              <img
                v-if="svgPreviewUrl"
                class="editor-svg-img"
                :src="svgPreviewUrl"
                :alt="title"
              />
            </div>
          </div>
        </div>
      </div>

      <footer v-if="!error" class="editor-status">
        <span v-if="loading">{{ t('Loading…') }}</span>
        <span v-else-if="showCode">Ln {{ cursorLine }}, Col {{ cursorCol }}</span>
        <span v-if="statusSizeLabel">{{ statusSizeLabel }}</span>
        <span v-if="langLabel && !compactUi">{{ langLabel }}</span>
        <span v-if="!compactUi">{{ highlightOn ? t('Highlight') : t('Plain text') }}</span>
        <span v-if="wrapOn && !compactUi">{{ t('Wrap') }}</span>
        <span v-if="paneMode === 'split' && !compactUi">{{ t('Split') }}</span>
        <span v-if="perfMode">{{ compactUi ? t('Perf') : t('Performance mode') }}</span>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.editor-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0;
}
.editor-work {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.editor-work.is-split {
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.editor-work.has-outline {
  display: grid;
  grid-template-columns: minmax(140px, 200px) 1fr;
}
.editor-work.has-outline.is-split {
  grid-template-columns: minmax(140px, 180px) 1fr 1fr;
}
.editor-work.is-edit-only:not(.has-outline) .editor-code-pane,
.editor-work.is-preview-only:not(.has-outline) .editor-preview-pane {
  flex: 1;
  width: 100%;
}
.editor-outline {
  min-height: 0;
  min-width: 0;
  overflow: auto;
  border-right: 1px solid color-mix(in srgb, var(--fg-color) 12%, transparent);
  background: color-mix(in srgb, var(--g2-color) 35%, transparent);
  display: flex;
  flex-direction: column;
  padding: 6px 0 10px;
}
.editor-outline-head {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  opacity: 0.55;
  padding: 6px 12px 8px;
}
.editor-outline-empty {
  margin: 0;
  padding: 8px 12px;
  font-size: 0.82rem;
  opacity: 0.55;
}
.editor-outline-item {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--fg-color);
  font: inherit;
  font-size: 0.82rem;
  text-align: start;
  padding: 6px 12px;
  cursor: pointer;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.editor-outline-item:hover {
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
.editor-outline-item[data-level='1'] { font-weight: 650; padding-inline-start: 12px; }
.editor-outline-item[data-level='2'] { padding-inline-start: 20px; }
.editor-outline-item[data-level='3'] { padding-inline-start: 28px; opacity: 0.95; }
.editor-outline-item[data-level='4'],
.editor-outline-item[data-level='5'],
.editor-outline-item[data-level='6'] { padding-inline-start: 36px; opacity: 0.85; font-size: 0.78rem; }
.editor-pane {
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.editor-work.is-split .editor-code-pane {
  border-right: 1px solid color-mix(in srgb, var(--fg-color) 12%, transparent);
}
.editor-work.is-reloading {
  opacity: 0.72;
  pointer-events: none;
}
.editor-error-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 2rem;
}
.editor-error-block p {
  margin: 0;
  max-width: 36rem;
}
.editor-preview-note {
  margin: 0;
  padding: 8px 16px;
  font-size: 0.78rem;
  opacity: 0.72;
  border-bottom: 1px solid color-mix(in srgb, var(--fg-color) 10%, transparent);
  flex: none;
}
.editor-cm-host {
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  text-align: left;
}
.editor-cm-host :deep(.cm-editor) {
  height: 100%;
}
.preview-loading,
.preview-error {
  padding: 1.5rem;
}
.editor-toolbar-scroll {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  width: 100%;
}
@media (max-width: 720px) {
  .editor-work.is-split {
    grid-template-columns: 1fr;
    grid-template-rows: 1fr 1fr;
  }
  .editor-work.is-split .editor-code-pane {
    border-right: none;
    border-bottom: 1px solid color-mix(in srgb, var(--fg-color) 12%, transparent);
  }
  .editor-work.has-outline {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr;
  }
  .editor-work.has-outline.is-split {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr 1fr;
  }
  .editor-outline {
    max-height: 28vh;
    border-right: none;
    border-bottom: 1px solid color-mix(in srgb, var(--fg-color) 12%, transparent);
  }
  .editor-toolbar-scroll {
    flex-wrap: nowrap;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    padding-bottom: 2px;
  }
  .editor-toolbar-scroll::-webkit-scrollbar {
    display: none;
  }
}
</style>
