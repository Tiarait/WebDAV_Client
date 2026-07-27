import { computed, onMounted, ref, watch, type Ref } from 'vue';
import type { ThemeMode } from './useTheme.js';
import {
  applyColors,
  applyOpacity,
  cloneScheme,
  COLOR_KEYS,
  loadCustomColors,
  LS_COLORS,
  LS_OPACITY,
  readOpacity,
  saveCustomColors,
} from '../palette/dom.js';
import { DEFAULT_COLORS, PRESET_PALETTES } from '../palette/presets.js';
import type { ColorKey, ColorScheme, OpacityKey } from '../palette/types.js';

export type {
  ColorKey,
  ColorScheme,
  OpacityKey,
  PalettePreset,
  ThemePalette,
} from '../palette/types.js';
export { PRESET_PALETTES } from '../palette/presets.js';
export { toColorInputValue } from '../palette/dom.js';

export function usePalette(theme: Ref<ThemeMode>) {
  const scheme = ref<ColorScheme>(loadCustomColors() ?? cloneScheme(DEFAULT_COLORS));
  const opacity = ref<Record<OpacityKey, number>>({
    topbar: readOpacity('topbar', 100),
    toolbar: readOpacity('toolbar', 100),
    sidebar: readOpacity('sidebar', 100),
    card: readOpacity('card', 38),
    border: readOpacity('border', 15),
  });

  const currentPalette = computed(() => scheme.value[theme.value]);

  const activePresetId = computed(() => {
    const cur = scheme.value[theme.value];
    const hit = PRESET_PALETTES.find(
      (p) => JSON.stringify(p.colors[theme.value]) === JSON.stringify(cur),
    );
    return hit?.id ?? null;
  });

  function applyAll() {
    if (typeof document === 'undefined') return;
    applyColors(scheme.value[theme.value], theme.value);
    (Object.keys(opacity.value) as OpacityKey[]).forEach((k) =>
      applyOpacity(k, opacity.value[k]),
    );
  }

  onMounted(applyAll);
  watch(theme, applyAll);

  function persist() {
    saveCustomColors(scheme.value);
    applyAll();
  }

  function applyPreset(id: string) {
    const preset = PRESET_PALETTES.find((p) => p.id === id);
    if (!preset) return;
    scheme.value = {
      ...scheme.value,
      [theme.value]: { ...preset.colors[theme.value] },
    };
    persist();
  }

  function setColor(key: ColorKey, value: string) {
    scheme.value = {
      ...scheme.value,
      [theme.value]: {
        ...scheme.value[theme.value],
        [key]: value,
      },
    };
    persist();
  }

  function setOpacity(key: OpacityKey, value: number) {
    const clamped = Math.min(100, Math.max(0, Math.round(value)));
    opacity.value = { ...opacity.value, [key]: clamped };
    try {
      localStorage.setItem(LS_OPACITY[key], String(clamped));
    } catch {
      /* ignore */
    }
    applyOpacity(key, clamped);
  }

  function resetColors() {
    try {
      localStorage.removeItem(LS_COLORS);
      (Object.keys(LS_OPACITY) as OpacityKey[]).forEach((k) => {
        localStorage.removeItem(LS_OPACITY[k]);
      });
    } catch {
      /* ignore */
    }
    scheme.value = cloneScheme(DEFAULT_COLORS);
    opacity.value = {
      topbar: 100,
      toolbar: 100,
      sidebar: 100,
      card: 38,
      border: 15,
    };
    applyAll();
  }

  return {
    scheme,
    currentPalette,
    opacity,
    presets: PRESET_PALETTES,
    colorKeys: COLOR_KEYS,
    activePresetId,
    applyPreset,
    setColor,
    setOpacity,
    resetColors,
    applyAll,
  };
}
