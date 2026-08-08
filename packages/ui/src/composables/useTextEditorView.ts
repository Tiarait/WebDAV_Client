import { Compartment, EditorState, Prec, Transaction } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { oneDark } from '@codemirror/theme-one-dark';
import { gotoLine, openSearchPanel, searchKeymap } from '@codemirror/search';
import { indentWithTab } from '@codemirror/commands';
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type Ref,
} from 'vue';
import type { DavResource } from '@webdav-client/core';
import { languageExtensionFor, languageLabelFor } from '../editor/cmLanguage.js';
import { fullEditorSetup, leanEditorSetup } from '../editor/cmSetup.js';
import {
  insertLink,
  wrapSelection,
} from '../editor/mdCommands.js';
import type { MdOutlineHeading } from '../editor/mdOutline.js';
import { formatMarkup } from '../editor/formatMarkup.js';
import { readUiPrefs, writeUiPrefs } from '../editor/editorUiPrefs.js';
import { isJsonName, isXmlishName } from '../editor/fileKind.js';
import {
  approxUtf8Bytes,
  isHtmlName,
  isMarkdownName,
  isPerfDoc,
  isSvgName,
} from '../editor/textLimits.js';
import { formatBytes } from '../format.js';
import { t } from '../i18n/index.js';
import { useEditorNarrow } from './useEditorNarrow.js';
import { createEditorPreview } from './textEditorViewPreview.js';
import { createBodyDialogHold } from '../dialogs/bodyDialogClass.js';

export type EditorPaneMode = 'edit' | 'preview' | 'split';

export interface TextEditorViewProps {
  open: boolean;
  item: DavResource | null;
  text: string;
  dirty: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
  byteSize?: number;
  perfMode?: boolean;
  theme?: 'light' | 'dark';
}

/**
 * CodeMirror host, preview panes, outline, and format actions for TextEditorSheet.
 * Keeps the Vue SFC presentational (template + chrome).
 */
export function useTextEditorView(
  props: TextEditorViewProps,
  emit: {
    (e: 'update:text', value: string): void;
    (e: 'save'): void;
  },
  dialogRef: Ref<HTMLDialogElement | null>,
  hostRef: Ref<HTMLElement | null>,
) {
  const { narrow, coarse } = useEditorNarrow(720);
  const bodyDialog = createBodyDialogHold();
  /** Phone / tablet-touch: no side-by-side split, compact chrome. */
  const compactUi = computed(() => narrow.value || coarse.value);

  const title = computed(() => props.item?.name || t('Edit'));
  const isMarkdown = computed(() =>
    isMarkdownName(props.item?.name || '', props.item?.mime),
  );
  const isHtml = computed(() => isHtmlName(props.item?.name || '', props.item?.mime));
  const isSvg = computed(() => isSvgName(props.item?.name || '', props.item?.mime));
  const isJson = computed(() =>
    isJsonName(props.item?.name || '', props.item?.mime),
  );
  const isXmlish = computed(() =>
    isXmlishName(props.item?.name || '', props.item?.mime, {
      treatSvgAsXml: isSvg.value,
    }),
  );
  const canPreview = computed(
    () => isMarkdown.value || isHtml.value || isSvg.value,
  );

  const perfMode = computed(
    () =>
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
  const paneMode = ref<EditorPaneMode>('edit');
  const highlightOn = ref(ui0.highlight);
  const wrapOn = ref(ui0.wrap);
  const cursorLine = ref(1);
  const cursorCol = ref(1);
  const statusSizeLabel = ref('');

  const showCode = computed(
    () => paneMode.value === 'edit' || paneMode.value === 'split',
  );
  const showPreview = computed(
    () =>
      canPreview.value &&
      (paneMode.value === 'preview' || paneMode.value === 'split'),
  );

  const {
    previewHtml,
    previewTruncated,
    htmlPreviewSrc,
    svgPreviewUrl,
    outlineOpen,
    outlineItems,
    schedulePreview,
    scheduleOutline,
    resetPreviewState,
    disposePreview,
  } = createEditorPreview({
    isMarkdown,
    isSvg,
    showPreview,
    perfMode,
  });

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

  function setPane(mode: EditorPaneMode) {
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
        resetPreviewState();
        bodyDialog.drop();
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
      bodyDialog.take();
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
    if (sizeTimer) clearTimeout(sizeTimer);
    disposePreview();
    destroyEditor();
    bodyDialog.drop();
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
    if (
      (e.metaKey || e.ctrlKey) &&
      e.shiftKey &&
      e.key.toLowerCase() === 'o' &&
      isMarkdown.value
    ) {
      e.preventDefault();
      toggleOutline();
    }
  }

  return {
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
  };
}
