/** Accent colors for saved servers (sidebar identity in tag browse, etc.). */
export type ServerColor =
  | 'teal'
  | 'indigo'
  | 'rose'
  | 'lime'
  | 'cyan'
  | 'violet'
  | 'amber'
  | 'slate';

export const SERVER_COLOR_PALETTE: {
  id: ServerColor;
  hex: string;
  labelKey: string;
}[] = [
  { id: 'teal', hex: '#14b8a6', labelKey: 'Teal' },
  { id: 'indigo', hex: '#6366f1', labelKey: 'Indigo' },
  { id: 'rose', hex: '#f43f5e', labelKey: 'Rose' },
  { id: 'lime', hex: '#84cc16', labelKey: 'Lime' },
  { id: 'cyan', hex: '#06b6d4', labelKey: 'Cyan' },
  { id: 'violet', hex: '#8b5cf6', labelKey: 'Violet' },
  { id: 'amber', hex: '#f59e0b', labelKey: 'Amber' },
  { id: 'slate', hex: '#64748b', labelKey: 'Slate' },
];

const IDS = new Set(SERVER_COLOR_PALETTE.map((c) => c.id));

export function isServerColor(v: unknown): v is ServerColor {
  return typeof v === 'string' && IDS.has(v as ServerColor);
}

export function serverColorHex(color: ServerColor | null | undefined): string | null {
  if (!color) return null;
  return SERVER_COLOR_PALETTE.find((c) => c.id === color)?.hex ?? null;
}

/** First palette color not in `taken` (falls back to teal if all used). */
export function nextFreeServerColor(taken: Iterable<ServerColor>): ServerColor {
  const used = new Set(taken);
  for (const c of SERVER_COLOR_PALETTE) {
    if (!used.has(c.id)) return c.id;
  }
  return SERVER_COLOR_PALETTE[0]!.id;
}
