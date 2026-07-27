<script setup lang="ts">
import { EditorView, basicSetup } from 'codemirror';
import { Compartment, EditorState } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { languageExtensionFor } from '../editor/cmLanguage.js';

const props = defineProps<{
  text: string;
  name?: string | null;
  mime?: string | null;
  theme?: 'light' | 'dark';
}>();

const hostRef = ref<HTMLElement | null>(null);
let view: EditorView | null = null;
const langCompartment = new Compartment();
const themeCompartment = new Compartment();

function themeExt() {
  return props.theme === 'dark' ? oneDark : [];
}

function langExt() {
  return languageExtensionFor(props.name || '', props.mime) || [];
}

function destroy() {
  view?.destroy();
  view = null;
}

function mount() {
  destroy();
  const host = hostRef.value;
  if (!host) return;
  view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: props.text,
      extensions: [
        basicSetup,
        langCompartment.of(langExt()),
        themeCompartment.of(themeExt()),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.lineWrapping,
        EditorView.theme({
          '&': { height: '100%', fontSize: '13px', background: 'transparent' },
          '.cm-scroller': {
            overflow: 'auto',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          },
          '.cm-content': { padding: '1rem 0' },
          '&.cm-focused': { outline: 'none' },
        }),
      ],
    }),
  });
}

onMounted(mount);
onBeforeUnmount(destroy);

watch(
  () => [props.text, props.name, props.mime] as const,
  () => mount(),
);

watch(
  () => props.theme,
  () => {
    view?.dispatch({
      effects: themeCompartment.reconfigure(themeExt()),
    });
  },
);
</script>

<template>
  <div ref="hostRef" class="wd-code-preview-host" />
</template>
