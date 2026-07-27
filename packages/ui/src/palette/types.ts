export type ColorKey = 'bg' | 'g1' | 'g2' | 'g3' | 'fg' | 'accent' | 'accent2';

export type ThemePalette = Record<ColorKey, string>;

export interface ColorScheme {
  light: ThemePalette;
  dark: ThemePalette;
}

export type OpacityKey = 'topbar' | 'toolbar' | 'sidebar' | 'card' | 'border';

export interface PalettePreset {
  id: string;
  /** English source key for i18n */
  nameKey: string;
  colors: ColorScheme;
}
