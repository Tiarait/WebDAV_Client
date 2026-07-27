<script setup lang="ts">
import { t } from '../i18n/index.js';

type PaneMode = 'edit' | 'preview' | 'split';

defineProps<{
  paneMode: PaneMode;
  canPreview: boolean;
  compactUi: boolean;
  showCode: boolean;
  highlightOn: boolean;
  wrapOn: boolean;
  perfMode: boolean;
  isMarkdown: boolean;
  isJson: boolean;
  canFormatMarkup: boolean;
  formatMarkupLabel: string;
  outlineOpen: boolean;
  loading: boolean;
  saving: boolean;
}>();

const emit = defineEmits<{
  'set-pane': [mode: PaneMode];
  'toggle-highlight': [];
  'toggle-wrap': [];
  'open-find': [];
  'open-goto-line': [];
  'toggle-outline': [];
  'format-json': [];
  'format-markup': [];
  compare: [];
  'md-heading': [];
  'md-bold': [];
  'md-italic': [];
  'md-code': [];
  'md-code-block': [];
  'md-link': [];
  'md-bullet': [];
  'md-quote': [];
}>();
</script>

<template>
  <div class="editor-toolbar" role="toolbar">
    <div class="editor-toolbar-scroll">
      <div class="editor-toolbar-group">
        <button
          type="button"
          class="editor-toggle-btn"
          :class="{ active: paneMode === 'edit' }"
          @click="emit('set-pane', 'edit')"
        >
          {{ t('Edit') }}
        </button>
        <button
          v-if="canPreview && !compactUi"
          type="button"
          class="editor-toggle-btn"
          :class="{ active: paneMode === 'split' }"
          :title="t('Split view')"
          @click="emit('set-pane', 'split')"
        >
          {{ t('Split') }}
        </button>
        <button
          v-if="canPreview"
          type="button"
          class="editor-toggle-btn"
          :class="{ active: paneMode === 'preview' }"
          :title="`${t('Preview')} (⌘/Ctrl+E)`"
          @click="emit('set-pane', 'preview')"
        >
          {{ t('Preview') }}
        </button>
      </div>

      <template v-if="showCode">
        <span class="editor-toolbar-sep" aria-hidden="true" />
        <div class="editor-toolbar-group">
          <button
            v-if="!compactUi || !perfMode"
            type="button"
            class="editor-toggle-btn"
            :class="{ active: highlightOn }"
            :title="t('Syntax highlighting')"
            @click="emit('toggle-highlight')"
          >
            {{ t('Highlight') }}
          </button>
          <button
            type="button"
            class="editor-toggle-btn"
            :class="{ active: wrapOn }"
            :title="t('Word wrap')"
            @click="emit('toggle-wrap')"
          >
            {{ t('Wrap') }}
          </button>
          <button
            type="button"
            class="editor-toggle-btn"
            :title="t('Find')"
            @click="emit('open-find')"
          >
            {{ t('Find') }}
          </button>
          <button
            type="button"
            class="editor-toggle-btn"
            :title="`${t('Go to line')} (⌘/Ctrl+G)`"
            @click="emit('open-goto-line')"
          >
            {{ compactUi ? '#' : t('Go to line') }}
          </button>
          <button
            v-if="isMarkdown"
            type="button"
            class="editor-toggle-btn"
            :class="{ active: outlineOpen }"
            :title="`${t('Outline')} (⌘/Ctrl+Shift+O)`"
            @click="emit('toggle-outline')"
          >
            {{ t('Outline') }}
          </button>
          <button
            v-if="isJson && !perfMode"
            type="button"
            class="editor-toggle-btn"
            :title="t('Format JSON')"
            @click="emit('format-json')"
          >
            {{ t('Format JSON') }}
          </button>
          <button
            v-if="canFormatMarkup"
            type="button"
            class="editor-toggle-btn"
            :title="formatMarkupLabel"
            @click="emit('format-markup')"
          >
            {{ formatMarkupLabel }}
          </button>
          <button
            type="button"
            class="editor-toggle-btn"
            :title="t('Compare with server')"
            :disabled="loading || saving"
            @click="emit('compare')"
          >
            {{ compactUi ? '⇄' : t('Compare') }}
          </button>
        </div>

        <template v-if="isMarkdown && !perfMode">
          <span class="editor-toolbar-sep" aria-hidden="true" />
          <div class="editor-toolbar-group editor-md-tools">
            <button
              type="button"
              class="editor-toggle-btn"
              :title="t('Heading')"
              @click="emit('md-heading')"
            >
              H
            </button>
            <button
              type="button"
              class="editor-toggle-btn editor-md-strong"
              :title="`${t('Bold')} (⌘/Ctrl+B)`"
              @click="emit('md-bold')"
            >
              B
            </button>
            <button
              type="button"
              class="editor-toggle-btn editor-md-em"
              :title="`${t('Italic')} (⌘/Ctrl+I)`"
              @click="emit('md-italic')"
            >
              I
            </button>
            <button
              type="button"
              class="editor-toggle-btn"
              :title="t('Inline code')"
              @click="emit('md-code')"
            >
              &lt;/&gt;
            </button>
            <button
              v-if="!compactUi"
              type="button"
              class="editor-toggle-btn"
              :title="t('Code block')"
              @click="emit('md-code-block')"
            >
              ```
            </button>
            <button
              type="button"
              class="editor-toggle-btn"
              :title="`${t('Link')} (⌘/Ctrl+K)`"
              @click="emit('md-link')"
            >
              {{ t('Link') }}
            </button>
            <button
              type="button"
              class="editor-toggle-btn"
              :title="t('Bullet list')"
              @click="emit('md-bullet')"
            >
              •
            </button>
            <button
              type="button"
              class="editor-toggle-btn"
              :title="t('Quote')"
              @click="emit('md-quote')"
            >
              "
            </button>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>
