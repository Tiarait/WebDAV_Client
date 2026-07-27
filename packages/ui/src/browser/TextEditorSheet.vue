<script setup lang="ts">
import { Compartment, EditorState, Prec, Transaction } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { oneDark } from '@codemirror/theme-one-dark';
import { gotoLine, openSearchPanel, searchKeymap } from '@codemirror/search';
import { indentWithTab } from '@codemirror/commands';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { DavResource } from '@webdav-client/core';
import { languageExtensionFor, languageLabelFor } from '../editor/cmLanguage.js';
import { fullEditorSetup, leanEditorSetup } from '../editor/cmSetup.js';
import {
  cycleHeading,
  insertFencedCode,
  insertLink,
  prefixLines,
  wrapSelection,
} from '../editor/mdCommands.js';
import { parseMdOutline, type MdOutlineHeading } from '../editor/mdOutline.js';
import { formatMarkup } from '../editor/formatMarkup.js';
import { readUiPrefs, writeUiPrefs } from '../editor/editorUiPrefs.js';
import EditorToolbar from './EditorToolbar.vue';
import {
  approxUtf8Bytes,
  EDITOR_PREVIEW_DEBOUNCE_LARGE_MS,
  EDITOR_PREVIEW_DEBOUNCE_MS,
  isHtmlName,
  isMarkdownName,
  isPerfDoc,
  isSvgName,
  previewSourceSlice,
} from '../editor/textLimits.js';
import { formatBytes } from '../format.js';
import { t, useI18n } from '../i18n/index.js';
import { renderMarkdown } from '../preview/markdown.js';
import { useEditorNarrow } from '../composables/useEditorNarrow.js';

const { locale } = useI18n();
const { narrow, coarse } = useEditorNarrow(720);
/** Phone / tablet-touch: no side-by-side split, compact chrome. */
const compactUi = computed(() => narrow.value || coarse.value);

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

type PaneMode = 'edit' | 'preview' | 'split';

const dialogRef = ref<HTMLDialogElement | null>(null);
const hostRef = ref<HTMLElement | null>(null);
const title = computed(() => props.item?.name || t('Edit'));
const isMarkdown = computed(() =>
  isMarkdownName(props.item?.name || '', props.item?.mime),
);
const isHtml = computed(() => isHtmlName(props.item?.name || '', props.item?.mime));
const isSvg = computed(() => isSvgName(props.item?.name || '', props.item?.mime));
const isJson = computed(() => {
  const n = (props.item?.name || '').toLowerCase();
  const m = (props.item?.mime || '').split(';')[0]?.trim().toLowerCase() || '';
  return n.endsWith('.json') || n.endsWith('.jsonc') || m === 'application/json';
});
const isXmlish = computed(() => {
  if (isSvg.value) return true;
  const n = (props.item?.name || '').toLowerCase();
  const m = (props.item?.mime || '').split(';')[0]?.trim().toLowerCase() || '';
  return (
    n.endsWith('.xml') ||
    n.endsWith('.xsl') ||
    n.endsWith('.plist') ||
    m === 'application/xml' ||
    m === 'text/xml'
  );
});
const canPreview = computed(
  () => isMarkdown.value || isHtml.value || isSvg.value,
);

const perfMode = computed(() =>
  props.perfMode === true ||
  isPerfDoc(props.byteSize ?? 0, props.text.length),
);

const canFormatMarkup = computed(
  () => (isHtml.value || isXmlish.value) && !perfMode.value,
);
const formatMarkupLabel = computed(() =>
  isHtml.value ? t('Format HTML') : t('Format XML'),
);

const ui0 = readUiPrefs();
const paneMode = ref<PaneMode>('edit');
const highlightOn = ref(ui0.highlight);
const wrapOn = ref(ui0.wrap);
const cursorLine = ref(1);
const cursorCol = ref(1);
const previewHtml = ref('');
const previewTruncated = ref(false);
const htmlPreviewSrc = ref('');
const svgPreviewUrl = ref('');
const statusSizeLabel = ref('');
const outlineOpen = ref(false);
const outlineItems = ref<MdOutlineHeading[]>([]);
let outlineTimer: ReturnType<typeof setTimeout> | null = null;

function revokeSvgPreviewUrl() {
  if (svgPreviewUrl.value) {
    URL.revokeObjectURL(svgPreviewUrl.value);
    svgPreviewUrl.value = '';
  }
}

function setSvgPreview(text: string) {
  revokeSvgPreviewUrl();
  const body = String(text || '').trim();
  if (!body) return;
  try {
    svgPreviewUrl.value = URL.createObjectURL(
      new Blob([body], { type: 'image/svg+xml' }),
    );
  } catch {
    svgPreviewUrl.value = '';
  }
}

const showCode = computed(
  () => paneMode.value === 'edit' || paneMode.value === 'split',
);
const showPreview = computed(
  () =>
    canPreview.value &&
    (paneMode.value === 'preview' || paneMode.value === 'split'),
);

const langLabel = computed(() =>
  languageLabelFor(props.item?.name || '', props.item?.mime),
);

let view: EditorView | null = null;
const editorMounted = ref(false);
const langCompartment = new Compartment();
const themeCompartment = new Compartment();
const wrapCompartment = new Compartment();
/** Avoid echo loops when syncing props.text → editor. */
let applyingExternal = false;
/** Same string reference we last emitted — skip full-doc read on parent echo. */
let lastEmitted: string | null = null;

let previewTimer: ReturnType<typeof setTimeout> | null = null;
let sizeTimer: ReturnType<typeof setTimeout> | null = null;
/** User toggled highlight/wrap while in perf mode — don't force defaults again. */
let userOverrodePerf = false;

function destroyEditor() {
  view?.destroy();
  view = null;
  editorMounted.value = false;
}

function themeExt() {
  return props.theme === 'dark' ? oneDark : [];
}

function langExt() {
  if (!highlightOn.value) return [];
  return languageExtensionFor(props.item?.name || '', props.item?.mime) || [];
}

function wrapExt() {
  return wrapOn.value ? EditorView.lineWrapping : [];
}

function updateCursor(v: EditorView) {
  const pos = v.state.selection.main.head;
  const line = v.state.doc.lineAt(pos);
  cursorLine.value = line.number;
  cursorCol.value = pos - line.from + 1;
}

function refreshStatusSize(text: string) {
  const run = () => {
    if (!props.dirty && props.byteSize != null && props.byteSize > 0) {
      statusSizeLabel.value = formatBytes(props.byteSize);
      return;
    }
    statusSizeLabel.value = formatBytes(approxUtf8Bytes(text));
  };
  if (!perfMode.value) {
    run();
    return;
  }
  if (sizeTimer) clearTimeout(sizeTimer);
  sizeTimer = setTimeout(() => {
    sizeTimer = null;
    run();
  }, 200);
}

function schedulePreview(text: string) {
  if (!showPreview.value) return;
  if (previewTimer) clearTimeout(previewTimer);

  const large = perfMode.value || text.length > 48_000;
  const delay = large
    ? EDITOR_PREVIEW_DEBOUNCE_LARGE_MS
    : EDITOR_PREVIEW_DEBOUNCE_MS;

  const paint = () => {
    previewTimer = null;
    if (isMarkdown.value) {
      const { text: slice, truncated } = previewSourceSlice(text);
      previewTruncated.value = truncated;
      previewHtml.value = renderMarkdown(slice);
      htmlPreviewSrc.value = '';
      revokeSvgPreviewUrl();
      return;
    }
    previewTruncated.value = false;
    previewHtml.value = '';
    if (isSvg.value) {
      htmlPreviewSrc.value = '';
      setSvgPreview(text);
      return;
    }
    // HTML: full document in iframe — truncating breaks markup.
    revokeSvgPreviewUrl();
    htmlPreviewSrc.value = text;
  };

  if (!large && text.length < 12_000) {
    paint();
    return;
  }
  previewTimer = setTimeout(paint, delay);
}

function applyPerfDefaults() {
  if (!perfMode.value || userOverrodePerf) return;
  highlightOn.value = false;
  // Keep wrap on narrow/touch — horizontal scroll is worse than wrap cost.
  if (!compactUi.value) wrapOn.value = false;
}

function mountEditor() {
  destroyEditor();
  const host = hostRef.value;
  if (!host) return;
  const startState = EditorState.create({
    doc: props.text,
    extensions: [
      perfMode.value ? leanEditorSetup() : fullEditorSetup(),
      langCompartment.of(langExt()),
      themeCompartment.of(themeExt()),
      wrapCompartment.of(wrapExt()),
      Prec.highest(
        keymap.of([
          ...searchKeymap,
          indentWithTab,
          {
            key: 'Mod-s',
            run: () => {
              requestSave();
              return true;
            },
          },
          {
            key: 'Mod-b',
            run: (v) => {
              if (isMarkdown.value) wrapSelection(v, '**');
              return true;
            },
          },
          {
            key: 'Mod-i',
            run: (v) => {
              if (isMarkdown.value) wrapSelection(v, '_');
              return true;
            },
          },
          {
            key: 'Mod-k',
            run: (v) => {
              if (isMarkdown.value) insertLink(v);
              return true;
            },
          },
          {
            key: 'Mod-g',
            run: (v) => {
              gotoLine(v);
              return true;
            },
          },
          {
            key: 'Mod-Alt-g',
            run: (v) => {
              gotoLine(v);
              return true;
            },
          },
          {
            key: 'Mod-Shift-o',
            run: () => {
              if (isMarkdown.value) toggleOutline();
              return true;
            },
          },
        ]),
      ),
      EditorView.updateListener.of((update) => {
        if (update.selectionSet || update.docChanged) updateCursor(update.view);
        if (!update.docChanged || applyingExternal) return;
        const next = update.state.doc.toString();
        lastEmitted = next;
        emit('update:text', next);
        refreshStatusSize(next);
        if (showPreview.value) schedulePreview(next);
        if (isMarkdown.value && outlineOpen.value) scheduleOutline(next);
      }),
      EditorView.theme({
        '&': { height: '100%', fontSize: '13.5px' },
        '.cm-scroller': {
          overflow: 'auto',
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
        },
        '.cm-content': { padding: '1rem 0' },
        '.cm-gutters': {
          background: 'transparent',
          borderRight:
            '1px solid color-mix(in srgb, var(--fg-color) 10%, transparent)',
        },
      }),
    ],
  });
  view = new EditorView({ state: startState, parent: host });
  editorMounted.value = true;
  updateCursor(view);
  refreshStatusSize(props.text);
  if (showCode.value) view.focus();
}

function withView(fn: (v: EditorView) => void) {
  if (view) fn(view);
}

function requestSave() {
  if (props.dirty && !props.saving && !props.loading) emit('save');
}

function setPane(mode: PaneMode) {
  if ((mode === 'preview' || mode === 'split') && !canPreview.value) return;
  // Split is unusable on narrow/touch — fall back to edit.
  if (mode === 'split' && compactUi.value) {
    mode = 'edit';
  }
  paneMode.value = mode;
  void nextTick(() => {
    view?.requestMeasure();
    if (showCode.value) view?.focus();
    if (showPreview.value) {
      const text = view?.state.doc.toString() ?? props.text;
      schedulePreview(text);
    }
  });
}

function cyclePane() {
  if (!canPreview.value) {
    setPane('edit');
    return;
  }
  if (compactUi.value) {
    setPane(paneMode.value === 'preview' ? 'edit' : 'preview');
    return;
  }
  if (paneMode.value === 'edit') setPane('split');
  else if (paneMode.value === 'split') setPane('preview');
  else setPane('edit');
}

function toggleHighlight() {
  userOverrodePerf = true;
  highlightOn.value = !highlightOn.value;
  if (!perfMode.value) writeUiPrefs(highlightOn.value, wrapOn.value);
  view?.dispatch({ effects: langCompartment.reconfigure(langExt()) });
}

function toggleWrap() {
  userOverrodePerf = true;
  wrapOn.value = !wrapOn.value;
  if (!perfMode.value) writeUiPrefs(highlightOn.value, wrapOn.value);
  view?.dispatch({ effects: wrapCompartment.reconfigure(wrapExt()) });
}

function openFind() {
  if (paneMode.value === 'preview') setPane('edit');
  void nextTick(() => {
    if (!view) mountEditor();
    if (view) openSearchPanel(view);
  });
}

function openGotoLine() {
  if (paneMode.value === 'preview') setPane('edit');
  void nextTick(() => {
    if (!view) mountEditor();
    if (view) gotoLine(view);
  });
}

function scheduleOutline(text: string) {
  if (!isMarkdown.value) {
    outlineItems.value = [];
    return;
  }
  if (outlineTimer) clearTimeout(outlineTimer);
  const delay = perfMode.value || text.length > 48_000 ? 280 : 80;
  outlineTimer = setTimeout(() => {
    outlineTimer = null;
    outlineItems.value = parseMdOutline(text);
  }, delay);
}

function toggleOutline() {
  outlineOpen.value = !outlineOpen.value;
  if (outlineOpen.value) {
    scheduleOutline(view?.state.doc.toString() ?? props.text);
  }
}

function jumpToOutline(item: MdOutlineHeading) {
  if (paneMode.value === 'preview') setPane('edit');
  void nextTick(() => {
    if (!view) mountEditor();
    if (!view) return;
    const line = view.state.doc.line(Math.min(item.line, view.state.doc.lines));
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 48 }),
    });
    view.focus();
    if (compactUi.value) outlineOpen.value = false;
  });
}

function formatJson() {
  if (!view || !isJson.value) return;
  try {
    const raw = view.state.doc.toString();
    const parsed = JSON.parse(raw) as unknown;
    const pretty = `${JSON.stringify(parsed, null, 2)}\n`;
    if (pretty === raw) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: pretty },
    });
  } catch {
    /* invalid JSON — leave as-is */
  }
}

function formatMarkupDoc() {
  if (!view || !canFormatMarkup.value) return;
  const raw = view.state.doc.toString();
  const mode = isHtml.value ? 'html' : 'xml';
  const pretty = formatMarkup(raw, mode);
  if (pretty === raw) return;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: pretty },
  });
}

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) {
      destroyEditor();
      paneMode.value = 'edit';
      outlineOpen.value = false;
      outlineItems.value = [];
      previewHtml.value = '';
      htmlPreviewSrc.value = '';
      previewTruncated.value = false;
      revokeSvgPreviewUrl();
      document.body.classList.remove('dialog');
      return;
    }
    const prefs = readUiPrefs();
    highlightOn.value = prefs.highlight;
    wrapOn.value = prefs.wrap;
    userOverrodePerf = false;
    applyPerfDefaults();
    // Narrow screens: wrap helps more than horizontal scroll.
    if (compactUi.value && !userOverrodePerf) wrapOn.value = true;
    await nextTick();
    const el = dialogRef.value;
    if (!el) return;
    if (!el.open) el.showModal();
    document.body.classList.add('dialog');
  },
);

watch(
  () => [props.open, props.loading, props.error, props.perfMode] as const,
  async ([isOpen, loading, error]) => {
    if (!isOpen) {
      destroyEditor();
      return;
    }
    if (error && !view) return;
    if (loading) {
      if (view) view.requestMeasure();
      return;
    }
    if (error) {
      destroyEditor();
      return;
    }
    if (perfMode.value) applyPerfDefaults();
    if (compactUi.value && !userOverrodePerf) wrapOn.value = true;
    await nextTick();
    if (!view) mountEditor();
    else {
      view.requestMeasure();
      refreshStatusSize(props.text);
      if (view && wrapOn.value) {
        view.dispatch({ effects: wrapCompartment.reconfigure(wrapExt()) });
      }
    }
  },
);

watch(
  () => props.text,
  (next) => {
    if (!view) {
      refreshStatusSize(next);
      if (showPreview.value) schedulePreview(next);
      return;
    }
    // Parent echo of our own emit (same reference) — no toString() on huge docs.
    if (next === lastEmitted) return;
    if (view.state.doc.length === next.length) {
      const cur = view.state.doc.toString();
      if (cur === next) {
        lastEmitted = next;
        return;
      }
    }
    applyingExternal = true;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: next },
      annotations: [Transaction.addToHistory.of(false)],
    });
    applyingExternal = false;
    lastEmitted = next;
    refreshStatusSize(next);
    if (showPreview.value) schedulePreview(next);
  },
);

watch(
  () => props.theme,
  () => {
    view?.dispatch({
      effects: themeCompartment.reconfigure(themeExt()),
    });
  },
);

watch(
  () => [props.item?.name, props.item?.mime, highlightOn.value] as const,
  () => {
    view?.dispatch({
      effects: langCompartment.reconfigure(langExt()),
    });
  },
);

watch(canPreview, (ok) => {
  if (!ok && paneMode.value !== 'edit') paneMode.value = 'edit';
});

watch(isMarkdown, (ok) => {
  if (!ok) {
    outlineOpen.value = false;
    outlineItems.value = [];
  }
});

watch(compactUi, (compact) => {
  if (compact && paneMode.value === 'split') setPane('edit');
});

watch(showPreview, (show) => {
  if (show) schedulePreview(view?.state.doc.toString() ?? props.text);
});

function onViewportChange() {
  view?.requestMeasure();
}

onMounted(() => {
  const vv = window.visualViewport;
  if (!vv) return;
  vv.addEventListener('resize', onViewportChange);
  vv.addEventListener('scroll', onViewportChange);
});

onUnmounted(() => {
  const vv = window.visualViewport;
  vv?.removeEventListener('resize', onViewportChange);
  vv?.removeEventListener('scroll', onViewportChange);
  if (previewTimer) clearTimeout(previewTimer);
  if (sizeTimer) clearTimeout(sizeTimer);
  if (outlineTimer) clearTimeout(outlineTimer);
  revokeSvgPreviewUrl();
  destroyEditor();
  document.body.classList.remove('dialog');
});

function onKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    requestSave();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e' && canPreview.value) {
    e.preventDefault();
    cyclePane();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'g' && !e.altKey) {
    e.preventDefault();
    openGotoLine();
  }
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o' && isMarkdown.value) {
    e.preventDefault();
    toggleOutline();
  }
}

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
