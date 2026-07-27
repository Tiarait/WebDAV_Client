import type { ColorScheme, PalettePreset } from './types.js';

export const DEFAULT_COLORS: ColorScheme = {
  light: {
    bg: '#f8f9fa',
    g1: '#eceff4',
    g2: '#d8dee9',
    g3: '#2e3440',
    fg: '#2e3440',
    accent: '#5e81ac',
    accent2: '#a3be8c',
  },
  dark: {
    bg: '#2e3440',
    g1: '#3b4252',
    g2: '#434c5e',
    g3: '#d8dee9',
    fg: '#d8dee9',
    accent: '#88c0d0',
    accent2: '#a3be8c',
  },
};

/** Pred theme presets (ported from the original settings.js). */
export const PRESET_PALETTES: PalettePreset[] = [
  {
    id: 'github-midnight',
    nameKey: 'GitHub Midnight',
    colors: {
      light: {
        bg: '#ffffff',
        g1: '#f6f8fa',
        g2: '#d0d7de',
        g3: '#0f172a',
        fg: '#0f172a',
        accent: '#0969da',
        accent2: '#1a7f37',
      },
      dark: {
        bg: '#0d1117',
        g1: '#161b22',
        g2: '#30363d',
        g3: '#f0f6fc',
        fg: '#f0f6fc',
        accent: '#58a6ff',
        accent2: '#3fb950',
      },
    },
  },
  {
    id: 'vscode',
    nameKey: 'VS Code Dark+',
    colors: {
      light: {
        bg: '#ffffff',
        g1: '#f3f3f3',
        g2: '#e5e5e5',
        g3: '#333333',
        fg: '#333333',
        accent: '#0078d4',
        accent2: '#13a10e',
      },
      dark: {
        bg: '#1e1e1e',
        g1: '#252526',
        g2: '#3c3c3c',
        g3: '#cccccc',
        fg: '#cccccc',
        accent: '#0078d4',
        accent2: '#13a10e',
      },
    },
  },
  {
    id: 'nordic',
    nameKey: 'Nordic',
    colors: {
      light: { ...DEFAULT_COLORS.light },
      dark: { ...DEFAULT_COLORS.dark },
    },
  },
  {
    id: 'dracula',
    nameKey: 'Dracula',
    colors: {
      light: {
        bg: '#f8f8f2',
        g1: '#f4f4f0',
        g2: '#e9e9e3',
        g3: '#282a36',
        fg: '#282a36',
        accent: '#bd93f9',
        accent2: '#50fa7b',
      },
      dark: {
        bg: '#282a36',
        g1: '#44475a',
        g2: '#55586a',
        g3: '#f8f8f2',
        fg: '#f8f8f2',
        accent: '#bd93f9',
        accent2: '#50fa7b',
      },
    },
  },
  {
    id: 'solarized',
    nameKey: 'Solarized',
    colors: {
      /* Surfaces stay in the teal/cream family; chrome (g2) is a clear step
         above g1 so cards/sidebar read, and text uses the extreme bases. */
      light: {
        bg: '#fdf6e3',
        g1: '#eee8d5',
        g2: '#d9d2c0',
        g3: '#586e75',
        fg: '#002b36',
        accent: '#268bd2',
        accent2: '#859900',
      },
      dark: {
        bg: '#002b36',
        g1: '#073642',
        g2: '#0a4a56',
        g3: '#93a1a1',
        fg: '#fdf6e3',
        accent: '#268bd2',
        accent2: '#b58900',
      },
    },
  },
  {
    id: 'catppuccin',
    nameKey: 'Catppuccin Latte',
    colors: {
      light: {
        bg: '#eff1f5',
        g1: '#e6e9ef',
        g2: '#dce0e8',
        g3: '#4c4f69',
        fg: '#4c4f69',
        accent: '#1e66f5',
        accent2: '#40a02b',
      },
      dark: {
        bg: '#24273a',
        g1: '#1e1e2e',
        g2: '#181825',
        g3: '#cdd6f4',
        fg: '#cdd6f4',
        accent: '#89b4fa',
        accent2: '#a6e3a1',
      },
    },
  },
  {
    id: 'one-light',
    nameKey: 'One Light',
    colors: {
      light: {
        bg: '#fafafa',
        g1: '#f0f0f0',
        g2: '#e5e5e5',
        g3: '#383a42',
        fg: '#383a42',
        accent: '#4078f2',
        accent2: '#50a14f',
      },
      dark: {
        bg: '#282c34',
        g1: '#21252b',
        g2: '#1c1f26',
        g3: '#abb2bf',
        fg: '#abb2bf',
        accent: '#61afef',
        accent2: '#98c379',
      },
    },
  },
  {
    id: 'material-you',
    nameKey: 'Material You',
    colors: {
      light: {
        bg: '#fffbfe',
        g1: '#f7f2fa',
        g2: '#f3edf7',
        g3: '#1c1b1f',
        fg: '#1c1b1f',
        accent: '#6750a4',
        accent2: '#7d5260',
      },
      dark: {
        bg: '#1c1b1f',
        g1: '#2b2930',
        g2: '#36343b',
        g3: '#e6e1e5',
        fg: '#e6e1e5',
        accent: '#d0bcff',
        accent2: '#f2b8b5',
      },
    },
  },
  {
    id: 'neon-glow',
    nameKey: 'Neon Glow',
    colors: {
      light: {
        bg: '#0a0a0a',
        g1: '#1a1a1a',
        g2: '#2a2a2a',
        g3: '#ffffff',
        fg: '#ffffff',
        accent: '#00ff88',
        accent2: '#ff00ff',
      },
      dark: {
        bg: '#000000',
        g1: '#0f0f0f',
        g2: '#1a1a1a',
        g3: '#ffffff',
        fg: '#ffffff',
        accent: '#00ff88',
        accent2: '#ff00ff',
      },
    },
  },
];
