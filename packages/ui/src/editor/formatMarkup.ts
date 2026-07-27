const VOID_HTML = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

/**
 * Lightweight pretty-printer for HTML / XML / SVG (no Prettier dependency).
 * Best-effort on incomplete buffers while editing.
 */
export function formatMarkup(src: string, mode: 'html' | 'xml' = 'html'): string {
  const input = String(src || '').replace(/^\uFEFF/, '');
  if (!input.trim()) return input;

  if (typeof DOMParser !== 'undefined' && mode === 'html') {
    try {
      const doc = new DOMParser().parseFromString(input, 'text/html');
      const err = doc.querySelector('parsererror');
      if (!err) {
        const serialized = serializeDom(doc, mode);
        if (serialized.trim()) return serialized;
      }
    } catch {
      /* fall through */
    }
  }

  return indentMarkup(input, mode);
}

function serializeDom(doc: Document, mode: 'html' | 'xml'): string {
  const parts: string[] = [];
  const doctype = doc.doctype;
  if (doctype) {
    parts.push(
      `<!DOCTYPE ${doctype.name}${
        doctype.publicId ? ` PUBLIC "${doctype.publicId}"` : ''
      }${doctype.systemId ? ` "${doctype.systemId}"` : ''}>`,
    );
  }
  const root =
    mode === 'html'
      ? doc.documentElement
      : (doc.documentElement ?? doc.firstElementChild);
  if (root) parts.push(formatElement(root, 0, mode));
  return `${parts.join('\n')}\n`;
}

function formatElement(el: Element, depth: number, mode: 'html' | 'xml'): string {
  const pad = '  '.repeat(depth);
  const name = el.tagName.toLowerCase();
  const voidish = mode === 'html' && VOID_HTML.has(name);
  let attrs = '';
  for (const a of Array.from(el.attributes)) {
    attrs += ` ${a.name}="${escapeAttr(a.value)}"`;
  }
  if (voidish) return `${pad}<${name}${attrs}>`;

  const children = Array.from(el.childNodes);
  if (!children.length) return `${pad}<${name}${attrs}></${name}>`;

  const onlyText =
    children.length === 1 && children[0]!.nodeType === Node.TEXT_NODE;
  if (onlyText) {
    const t = (children[0] as Text).data.replace(/\s+/g, ' ').trim();
    if (t.length < 80) return `${pad}<${name}${attrs}>${escapeText(t)}</${name}>`;
  }

  const lines = [`${pad}<${name}${attrs}>`];
  for (const child of children) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      lines.push(formatElement(child as Element, depth + 1, mode));
    } else if (child.nodeType === Node.TEXT_NODE) {
      const t = (child as Text).data.replace(/\s+/g, ' ').trim();
      if (t) lines.push(`${'  '.repeat(depth + 1)}${escapeText(t)}`);
    } else if (child.nodeType === Node.COMMENT_NODE) {
      lines.push(`${'  '.repeat(depth + 1)}<!--${(child as Comment).data}-->`);
    }
  }
  lines.push(`${pad}</${name}>`);
  return lines.join('\n');
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Regex/token indent fallback when DOMParser is unavailable or fails. */
export function indentMarkup(src: string, mode: 'html' | 'xml' = 'html'): string {
  const tokens = src
    .replace(/>\s+</g, '><')
    .replace(/\r\n/g, '\n')
    .split(/(?=<)|(?<=>)/)
    .map((t) => t.trim())
    .filter(Boolean);

  let depth = 0;
  const out: string[] = [];
  for (const tok of tokens) {
    if (/^<\//.test(tok)) depth = Math.max(0, depth - 1);
    out.push(`${'  '.repeat(depth)}${tok}`);
    if (
      /^<[^/!?][^>]*[^/]>$/.test(tok) ||
      (/^<[^/!?][^>]*>$/.test(tok) && !isVoidToken(tok, mode))
    ) {
      if (!/^<\//.test(tok) && !/\/>$/.test(tok) && !isVoidToken(tok, mode)) {
        depth += 1;
      }
    }
  }
  return `${out.join('\n')}\n`;
}

function isVoidToken(tok: string, mode: 'html' | 'xml'): boolean {
  if (mode === 'xml') return /\/>$/.test(tok);
  const m = tok.match(/^<\/?([a-zA-Z][\w:-]*)/);
  if (!m) return false;
  return VOID_HTML.has(m[1]!.toLowerCase()) || /\/>$/.test(tok);
}
