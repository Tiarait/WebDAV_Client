import { onMounted, ref, watch } from 'vue';

export type ThemeMode = 'light' | 'dark';

const LS_KEY = 'theme';

function systemTheme(): ThemeMode {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

/** Saved theme, or OS preference when nothing saved yet. */
export function readTheme(): ThemeMode {
  try {
    const t = localStorage.getItem(LS_KEY);
    if (t === 'light' || t === 'dark') return t;
  } catch {
    /* ignore */
  }
  return systemTheme();
}

function applyTheme(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(LS_KEY, theme);
  } catch {
    /* ignore */
  }
}

export function useTheme() {
  const theme = ref<ThemeMode>(
    typeof document !== 'undefined' ? readTheme() : 'dark',
  );

  applyTheme(theme.value);
  onMounted(() => applyTheme(theme.value));
  watch(theme, (t) => applyTheme(t));

  function toggle() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark';
  }

  function setTheme(t: ThemeMode) {
    theme.value = t;
  }

  return { theme, toggle, setTheme };
}
