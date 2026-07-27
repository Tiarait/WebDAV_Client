/**
 * Minimal, dependency-free Markdown → HTML subset for preview:
 * headings, bold/italic, inline code, fenced code, lists, quotes, hr, tables, links/images.
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

/** Blocks obviously dangerous schemes; anything else (http(s), mailto, relative) passes through. */
function safeUrl(url: string): string {
  return /^\s*(javascript|vbscript|data):/i.test(url) ? '#' : url.trim();
}

function inline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${code}</code>`);
  out = out.replace(
    /\*\*([^*]+)\*\*|__([^_]+)__/g,
    (_m, a: string, b: string) => `<strong>${a ?? b}</strong>`,
  );
  out = out.replace(/\*([^*]+)\*|_([^_]+)_/g, (_m, a: string, b: string) => `<em>${a ?? b}</em>`);
  out = out.replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)/g,
    (_m, alt: string, src: string) =>
      `<img alt="${escapeAttr(alt)}" src="${escapeAttr(safeUrl(src))}" />`,
  );
  out = out.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_m, label: string, href: string) =>
      `<a href="${escapeAttr(safeUrl(href))}" target="_blank" rel="noopener noreferrer">${label}</a>`,
  );
  return out;
}

function isTableSep(line: string): boolean {
  const s = line.trim();
  if (!s.includes('|') || !s.includes('-')) return false;
  return /^:?\s*\|?[\s:|-]+\|[\s:|-]*\|?\s*:?$/.test(s) || /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(s);
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function alignFromSep(cell: string): 'left' | 'center' | 'right' | null {
  const t = cell.trim();
  const left = t.startsWith(':');
  const right = t.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  if (left) return 'left';
  return null;
}

export function renderMarkdown(src: string): string {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let inQuote = false;

  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  const closeQuote = () => {
    if (inQuote) {
      html.push('</blockquote>');
      inQuote = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    if (/^\s*```/.test(line)) {
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        closeList();
        closeQuote();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    // GFM table: header + separator + body rows
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSep(lines[i + 1]!)
    ) {
      closeList();
      closeQuote();
      const header = splitTableRow(line);
      const aligns = splitTableRow(lines[i + 1]!).map(alignFromSep);
      html.push('<div class="md-table-wrap"><table>');
      html.push('<thead><tr>');
      for (let c = 0; c < header.length; c++) {
        const a = aligns[c];
        const style = a ? ` style="text-align:${a}"` : '';
        html.push(`<th${style}>${inline(header[c]!)}</th>`);
      }
      html.push('</tr></thead><tbody>');
      i += 2;
      while (i < lines.length) {
        const row = lines[i]!;
        if (!row.trim() || !row.includes('|') || isTableSep(row)) break;
        const cells = splitTableRow(row);
        html.push('<tr>');
        for (let c = 0; c < header.length; c++) {
          const a = aligns[c];
          const style = a ? ` style="text-align:${a}"` : '';
          html.push(`<td${style}>${inline(cells[c] ?? '')}</td>`);
        }
        html.push('</tr>');
        i += 1;
      }
      i -= 1;
      html.push('</tbody></table></div>');
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      closeList();
      closeQuote();
      const level = heading[1]!.length;
      html.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
      continue;
    }

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      closeList();
      closeQuote();
      html.push('<hr />');
      continue;
    }

    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    const ul = ol ? null : line.match(/^\s*[-*]\s+(.*)$/);
    const item = ol ?? ul;
    if (item) {
      closeQuote();
      const kind = ol ? 'ol' : 'ul';
      if (listType !== kind) {
        closeList();
        html.push(`<${kind}>`);
        listType = kind;
      }
      html.push(`<li>${inline(item[1]!)}</li>`);
      continue;
    }
    closeList();

    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      if (!inQuote) {
        html.push('<blockquote>');
        inQuote = true;
      }
      const q = quote[1]!.trim();
      if (q) html.push(`<p>${inline(q)}</p>`);
      continue;
    }
    closeQuote();

    if (!line.trim()) continue;
    html.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  closeQuote();
  if (inCode) html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  return html.join('\n');
}

export function isMarkdownFile(name: string, mime?: string | null): boolean {
  if (mime && /^text\/markdown/i.test(mime)) return true;
  return /\.(md|markdown)$/i.test(name);
}
