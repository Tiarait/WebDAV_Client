<script setup lang="ts">
import { ref, watch } from 'vue';
import { t, useI18n } from '../i18n/index.js';
import {
  PRESET_PALETTES,
  toColorInputValue,
  type ColorKey,
  type OpacityKey,
  type ThemePalette,
} from '../composables/usePalette.js';
import type { AppPrefs, FileOpenAction } from '../composables/useAppPrefs.js';
import type { SettingsCategory } from './settingsCategories.js';

const { locale } = useI18n();

const props = defineProps<{
  category: SettingsCategory;
  theme: 'light' | 'dark';
  palette: ThemePalette;
  activePresetId: string | null;
  opacity: Record<OpacityKey, number>;
  prefs: AppPrefs;
}>();

const emit = defineEmits<{
  toggleTheme: [];
  applyPreset: [id: string];
  setColor: [key: ColorKey, value: string];
  setOpacity: [key: OpacityKey, value: number];
  resetColors: [];
  resetAllSettings: [];
  setFileOpenAction: [action: FileOpenAction];
  setDoubleClickToOpen: [on: boolean];
  setRenameOnNameClick: [on: boolean];
  setMediumSizePreviews: [on: boolean];
  setDualPane: [on: boolean];
  exportSettings: [includePasswords: boolean];
  importSettings: [file: File];
}>();

const includePasswords = ref(false);
const importInput = ref<HTMLInputElement | null>(null);
const customColorsOpen = ref(false);
/** Which system help tip is open (`null` = none). */
const helpTip = ref<'export' | 'import' | null>(null);

watch(
  () => props.category,
  () => {
    helpTip.value = null;
  },
);

function toggleHelp(id: 'export' | 'import') {
  helpTip.value = helpTip.value === id ? null : id;
}

function onImportPick() {
  importInput.value?.click();
}

function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) emit('importSettings', file);
}

const colorFields: { key: ColorKey; labelKey: string }[] = [
  { key: 'bg', labelKey: 'Background' },
  { key: 'fg', labelKey: 'Text' },
  { key: 'g1', labelKey: 'Surface 1' },
  { key: 'g2', labelKey: 'Surface 2' },
  { key: 'g3', labelKey: 'Surface 3' },
  { key: 'accent', labelKey: 'Accent' },
  { key: 'accent2', labelKey: 'Accent 2' },
];

const opacityFields: { key: OpacityKey; labelKey: string }[] = [
  { key: 'topbar', labelKey: 'Topbar' },
  { key: 'toolbar', labelKey: 'Toolbar' },
  { key: 'sidebar', labelKey: 'Sidebar' },
  { key: 'card', labelKey: 'Cards' },
  { key: 'border', labelKey: 'Borders & dividers' },
];

const openActions: { id: FileOpenAction; labelKey: string }[] = [
  { id: 'preview', labelKey: 'Preview' },
  { id: 'download', labelKey: 'Download' },
  { id: 'browser', labelKey: 'Open in browser' },
  { id: 'menu', labelKey: 'Menu' },
];

function previewColors(
  id: string,
  theme: 'light' | 'dark',
): string[] {
  const preset = PRESET_PALETTES.find((p) => p.id === id);
  if (!preset) return [];
  const p = preset.colors[theme];
  return [p.bg, p.g1, p.accent, p.accent2];
}

function onColorInput(key: ColorKey, e: Event) {
  emit('setColor', key, (e.target as HTMLInputElement).value);
}

function onOpacityInput(key: OpacityKey, e: Event) {
  emit('setOpacity', key, Number((e.target as HTMLInputElement).value));
}
</script>

<template>
  <div
    class="wd-settings-pane"
    role="region"
    :aria-label="t('Settings')"
    :data-i18n="locale"
  >
    <div class="wd-settings-content">
      <!-- Appearance -->
      <section v-if="category === 'appearance'" class="wd-settings-section">
        <div class="wd-settings-row">
          <label class="wd-settings-toggle-label">
            <input
              type="checkbox"
              class="wd-settings-theme-toggle liquid-3"
              :checked="theme === 'dark'"
              @change="emit('toggleTheme')"
            />
            <span class="wd-settings-toggle-text">
              <strong>{{ t('Dark theme') }}</strong>
            </span>
          </label>
        </div>

        <div class="wd-settings-palette">
          <h4>{{ t('Color Palette') }}</h4>
          <p class="wd-settings-desc">
            {{ t('Choose a preset or customize the color scheme') }}
          </p>
          <div class="wd-preset-palettes">
            <button
              v-for="preset in PRESET_PALETTES"
              :key="preset.id"
              type="button"
              class="wd-preset-palette"
              :class="{ active: activePresetId === preset.id }"
              @click="emit('applyPreset', preset.id)"
            >
              <span class="wd-preset-preview" aria-hidden="true">
                <span
                  v-for="(c, i) in previewColors(preset.id, theme)"
                  :key="i"
                  :style="{ background: c }"
                />
              </span>
              <span class="wd-preset-name">{{ t(preset.nameKey) }}</span>
            </button>
          </div>

          <details class="wd-settings-spoiler" :open="customColorsOpen" @toggle="customColorsOpen = ($event.target as HTMLDetailsElement).open">
            <summary class="wd-settings-spoiler-sum">
              {{ t('Custom colors') }}
            </summary>
            <div class="wd-color-inputs">
              <label v-for="field in colorFields" :key="field.key">
                <span>{{ t(field.labelKey) }}</span>
                <input
                  type="color"
                  :value="toColorInputValue(palette[field.key])"
                  @input="onColorInput(field.key, $event)"
                />
              </label>
            </div>
          </details>

          <div class="wd-opacity-section">
            <h4>{{ t('Opacity Settings') }}</h4>
            <div class="wd-opacity-inputs">
              <label
                v-for="field in opacityFields"
                :key="field.key"
                :style="{ '--preview-opacity': opacity[field.key] / 100 }"
              >
                <span>{{ t(field.labelKey) }}</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  :value="opacity[field.key]"
                  @input="onOpacityInput(field.key, $event)"
                />
                <span class="opacity-value">{{ opacity[field.key] }}%</span>
              </label>
            </div>
          </div>

          <button type="button" class="wd-settings-reset" @click="emit('resetColors')">
            {{ t('Reset theme') }}
          </button>
        </div>
      </section>

      <!-- Behavior -->
      <section v-else-if="category === 'behavior'" class="wd-settings-section">
        <div class="wd-settings-row wd-settings-row-stack">
          <div class="wd-settings-row-label">
            <strong>{{ t('Action on click') }}</strong>
          </div>
          <div class="wd-settings-choice-group" role="radiogroup" :aria-label="t('Action on click')">
            <label
              v-for="opt in openActions"
              :key="opt.id"
              class="wd-settings-choice"
              :class="{ active: prefs.fileOpenAction === opt.id }"
            >
              <input
                type="radio"
                name="file-open-action"
                :value="opt.id"
                :checked="prefs.fileOpenAction === opt.id"
                @change="emit('setFileOpenAction', opt.id)"
              />
              <span>{{ t(opt.labelKey) }}</span>
            </label>
          </div>
        </div>

        <div class="wd-settings-row">
          <label class="wd-settings-toggle-label">
            <input
              type="checkbox"
              class="liquid-3"
              :checked="prefs.doubleClickToOpen"
              @change="
                emit(
                  'setDoubleClickToOpen',
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            <span class="wd-settings-toggle-text">
              <strong>{{ t('Double-click to open') }}</strong>
              <span class="wd-settings-desc">{{
                t('Single click selects; double-click opens. Like Finder.')
              }}</span>
            </span>
          </label>
        </div>

        <div class="wd-settings-row">
          <label
            class="wd-settings-toggle-label"
            :class="{ disabled: !prefs.doubleClickToOpen }"
          >
            <input
              type="checkbox"
              class="liquid-3"
              :checked="prefs.renameOnNameClick"
              :disabled="!prefs.doubleClickToOpen"
              @change="
                emit(
                  'setRenameOnNameClick',
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            <span class="wd-settings-toggle-text">
              <strong>{{ t('Click name to rename') }}</strong>
              <span class="wd-settings-desc">{{
                t(
                  'With double-click mode: select an item, then click its name again to rename.',
                )
              }}</span>
            </span>
          </label>
        </div>

        <div class="wd-settings-row">
          <label class="wd-settings-toggle-label">
            <input
              type="checkbox"
              class="liquid-3"
              :checked="prefs.mediumSizePreviews"
              @change="
                emit(
                  'setMediumSizePreviews',
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            <span class="wd-settings-toggle-text">
              <strong>{{ t('Previews at medium size') }}</strong>
              <span class="wd-settings-desc">{{
                t(
                  'Show image thumbnails when the listing is set to Medium. Large always shows them; Small never does.',
                )
              }}</span>
            </span>
          </label>
        </div>

        <div class="wd-settings-row">
          <label class="wd-settings-toggle-label">
            <input
              type="checkbox"
              class="liquid-3"
              :checked="prefs.dualPane"
              @change="
                emit('setDualPane', ($event.target as HTMLInputElement).checked)
              "
            />
            <span class="wd-settings-toggle-text">
              <strong>{{ t('Dual pane') }}</strong>
              <span class="wd-settings-desc">{{
                t(
                  'Two folders side by side. Each pane can use a different server; drag between them to copy.',
                )
              }}</span>
            </span>
          </label>
        </div>
      </section>

      <!-- System -->
      <section v-else-if="category === 'system'" class="wd-settings-section wd-settings-system">
        <div class="wd-settings-row wd-settings-action-block">
          <div class="wd-settings-action-head">
            <strong class="wd-settings-action-title">{{ t('Export settings') }}</strong>
            <button
              type="button"
              class="wd-settings-help"
              :class="{ open: helpTip === 'export' }"
              :aria-expanded="helpTip === 'export'"
              :aria-label="t('Help')"
              @click="toggleHelp('export')"
            >
              ?
            </button>
          </div>
          <div
            v-if="helpTip === 'export'"
            class="wd-settings-help-tip"
            role="note"
          >
            <p>{{
              t(
                'Saves appearance, behavior, servers, and (later) pins and tags as a JSON file.',
              )
            }}</p>
            <p>{{
              t(
                'Passwords will be stored in the file in plain text. Keep the file private.',
              )
            }}</p>
          </div>
          <label class="wd-settings-toggle-label wd-settings-export-opt">
            <input v-model="includePasswords" type="checkbox" class="liquid-3" />
            <span class="wd-settings-toggle-text">
              <strong>{{ t('Include passwords') }}</strong>
            </span>
          </label>
          <button
            type="button"
            class="wd-settings-reset"
            @click="emit('exportSettings', includePasswords)"
          >
            {{ t('Export') }}
          </button>
        </div>

        <div class="wd-settings-row wd-settings-action-block">
          <div class="wd-settings-action-head">
            <strong class="wd-settings-action-title">{{ t('Import settings') }}</strong>
            <button
              type="button"
              class="wd-settings-help"
              :class="{ open: helpTip === 'import' }"
              :aria-expanded="helpTip === 'import'"
              :aria-label="t('Help')"
              @click="toggleHelp('import')"
            >
              ?
            </button>
          </div>
          <div
            v-if="helpTip === 'import'"
            class="wd-settings-help-tip"
            role="note"
          >
            <p>{{
              t('Replaces current settings with those from a backup file. The app will reload.')
            }}</p>
          </div>
          <input
            ref="importInput"
            type="file"
            accept="application/json,.json"
            class="wd-settings-file-input"
            @change="onImportFile"
          />
          <button type="button" class="wd-settings-reset wd-settings-reset-secondary" @click="onImportPick">
            {{ t('Import') }}
          </button>
        </div>

        <div class="wd-settings-row wd-settings-action-block wd-settings-action-block-last">
          <div class="wd-settings-action-head">
            <strong class="wd-settings-action-title">{{ t('Reset all settings') }}</strong>
          </div>
          <p class="wd-settings-desc">{{
            t(
              'Resets appearance, behavior, view, and sort. Servers, pins, and tags stay.',
            )
          }}</p>
          <button
            type="button"
            class="wd-settings-reset wd-settings-reset-danger"
            @click="emit('resetAllSettings')"
          >
            {{ t('Reset all settings') }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
