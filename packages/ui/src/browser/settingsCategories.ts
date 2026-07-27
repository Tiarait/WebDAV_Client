/** Shared Settings category ids + nav metadata (Sidebar tabs + SettingsPanel). */

export type SettingsCategory = 'appearance' | 'behavior' | 'system';

export const SETTINGS_CATEGORIES: {
  id: SettingsCategory;
  labelKey: string;
  descKey: string;
  icon: string;
}[] = [
  {
    id: 'appearance',
    labelKey: 'Appearance',
    descKey: 'Theme, colors, opacity',
    icon: 'moon',
  },
  {
    id: 'behavior',
    labelKey: 'Behavior',
    descKey: 'Action on click',
    icon: 'open-file',
  },
  {
    id: 'system',
    labelKey: 'System',
    descKey: 'Import and export settings',
    icon: 'download',
  },
];

export function settingsCategoryLabel(id: SettingsCategory): string {
  return SETTINGS_CATEGORIES.find((c) => c.id === id)?.labelKey ?? 'Settings';
}
