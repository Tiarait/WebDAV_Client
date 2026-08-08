/** Detect editable file kinds from name + mime (editor sheet / toolbar). */

export function isJsonName(name: string, mime?: string | null): boolean {
  const n = name.toLowerCase();
  const m = (mime || '').split(';')[0]?.trim().toLowerCase() || '';
  return n.endsWith('.json') || n.endsWith('.jsonc') || m === 'application/json';
}

export function isXmlishName(
  name: string,
  mime?: string | null,
  opts?: { treatSvgAsXml?: boolean },
): boolean {
  if (opts?.treatSvgAsXml) return true;
  const n = name.toLowerCase();
  const m = (mime || '').split(';')[0]?.trim().toLowerCase() || '';
  return (
    n.endsWith('.xml') ||
    n.endsWith('.xsl') ||
    n.endsWith('.plist') ||
    m === 'application/xml' ||
    m === 'text/xml'
  );
}
