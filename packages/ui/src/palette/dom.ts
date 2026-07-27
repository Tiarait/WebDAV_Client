import type { ThemeMode } from '../composables/useTheme.js';
import { DEFAULT_COLORS } from './presets.js';
import type { ColorKey, ColorScheme, OpacityKey, ThemePalette } from './types.js';

export const LS_COLORS = 'custom_colors';
export const LS_OPACITY: Record<OpacityKey, string> = {
  topbar: 'topbar_opacity',
  toolbar: 'toolbar_opacity',
  sidebar: 'sidebar_opacity',
  card: 'card_opacity',
  border: 'border_opacity',
};

export const COLOR_KEYS: ColorKey[] = ['bg', 'g1', 'g2', 'g3', 'fg', 'accent', 'accent2'];

export function cloneScheme(scheme: ColorScheme): ColorScheme {
  return {
    light: { ...scheme.light },
    dark: { ...scheme.dark },
  };
}

export function loadCustomColors(): ColorScheme | null {
  try {
    const raw = localStorage.getItem(LS_COLORS);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ColorScheme>;
    if (!parsed?.light || !parsed?.dark) return null;
    return {
      light: { ...DEFAULT_COLORS.light, ...parsed.light },
      dark: { ...DEFAULT_COLORS.dark, ...parsed.dark },
    };
  } catch {
    return null;
  }
}

export function saveCustomColors(scheme: ColorScheme) {
  localStorage.setItem(LS_COLORS, JSON.stringify(scheme));
}

export function readOpacity(key: OpacityKey, fallback: number): number {
  try {
    const v = localStorage.getItem(LS_OPACITY[key]);
    if (v == null) return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : fallback;
  } catch {
    return fallback;
  }
}

/** Convert #rgb / #rrggbb / rgba() → #rrggbb for `<input type="color">`. */
export function toColorInputValue(color: string): string {
  const c = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(c)) {
    const r = c[1]!;
    const g = c[2]!;
    const b = c[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const m = c.match(
    /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i,
  );
  if (m) {
    const hex = (n: string) => Number(n).toString(16).padStart(2, '0');
    return `#${hex(m[1]!)}${hex(m[2]!)}${hex(m[3]!)}`;
  }
  return '#000000';
}

export function applyColors(palette: ThemePalette, _theme: ThemeMode) {
  const root = document.documentElement;
  root.style.setProperty('--bg-color', palette.bg);
  root.style.setProperty('--g1-color', palette.g1);
  root.style.setProperty('--g2-color', palette.g2);
  root.style.setProperty('--g3-color', palette.g3);
  root.style.setProperty('--fg-color', palette.fg);
  root.style.setProperty('--accent', palette.accent);
  root.style.setProperty('--accent2', palette.accent2 || '#10b981');
  root.style.setProperty('--accent-2', palette.accent2 || '#10b981');
  // --border-color / --panel-border come from applyOpacity('border') (fg-based).
}

export function applyOpacity(type: OpacityKey, value: number) {
  const root = document.documentElement;
  switch (type) {
    case 'topbar':
      root.style.setProperty(
        '--topbar-bg',
        `color-mix(in srgb, var(--g2-color) ${value}%, transparent)`,
      );
      break;
    case 'toolbar':
      root.style.setProperty(
        '--toolbar-bg',
        `color-mix(in srgb, var(--g2-color) ${value}%, transparent)`,
      );
      break;
    case 'sidebar':
      root.style.setProperty(
        '--sidebar-bg',
        `color-mix(in srgb, var(--g2-color) ${value}%, transparent)`,
      );
      break;
    case 'card':
      root.style.setProperty('--card-opacity', String(value));
      break;
    case 'border': {
      /* Use fg so dividers stay visible on g2 chrome (sidebar/topbar). */
      root.style.setProperty(
        '--border-color',
        `color-mix(in srgb, var(--fg-color) ${value}%, transparent)`,
      );
      root.style.setProperty(
        '--panel-border',
        'color-mix(in srgb, var(--fg-color) 15%, transparent)',
      );
      break;
    }
  }
}
