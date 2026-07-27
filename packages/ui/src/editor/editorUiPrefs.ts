const LS_UI = 'wd_editor_ui';

export function readUiPrefs(): { highlight: boolean; wrap: boolean } {
  try {
    const raw = localStorage.getItem(LS_UI);
    if (!raw) return { highlight: true, wrap: true };
    const o = JSON.parse(raw) as { highlight?: unknown; wrap?: unknown };
    return {
      highlight: o.highlight !== false,
      wrap: o.wrap !== false,
    };
  } catch {
    return { highlight: true, wrap: true };
  }
}

export function writeUiPrefs(highlight: boolean, wrap: boolean) {
  try {
    localStorage.setItem(LS_UI, JSON.stringify({ highlight, wrap }));
  } catch {
    /* ignore */
  }
}
