/** Namespace-agnostic XML helpers (WebDAV uses DAV: / custom prefixes). */

export function elementsByLocalName(root: ParentNode, localName: string): Element[] {
  const out: Element[] = [];
  const all = (root as Document | Element).getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all.item(i);
    if (el && el.localName === localName) out.push(el);
  }
  return out;
}

export function firstByLocalName(root: ParentNode, localName: string): Element | null {
  return elementsByLocalName(root, localName)[0] ?? null;
}

export function textByLocalName(root: ParentNode, ...names: string[]): string | null {
  for (const name of names) {
    const el = firstByLocalName(root, name);
    const t = el?.textContent?.trim();
    if (t) return t;
  }
  return null;
}

export function hasCollection(responseNode: Element): boolean {
  return elementsByLocalName(responseNode, 'collection').length > 0;
}
