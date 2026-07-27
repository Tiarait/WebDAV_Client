import type { Extension } from '@codemirror/state';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { xml } from '@codemirror/lang-xml';

/** Pick a CodeMirror language extension from file name / mime. */
export function languageExtensionFor(
  name: string,
  mime?: string | null,
): Extension | null {
  const lower = name.toLowerCase();
  const m = (mime || '').split(';')[0]?.trim().toLowerCase() || '';

  if (lower.endsWith('.json') || m === 'application/json' || m.endsWith('+json')) {
    return json();
  }
  if (
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.mdown') ||
    m === 'text/markdown' ||
    m === 'text/x-markdown'
  ) {
    return markdown();
  }
  if (lower.endsWith('.html') || lower.endsWith('.htm') || m === 'text/html') {
    return html();
  }
  if (
    lower.endsWith('.css') ||
    lower.endsWith('.scss') ||
    lower.endsWith('.less') ||
    m === 'text/css'
  ) {
    return css();
  }
  if (
    lower.endsWith('.xml') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.xsl') ||
    lower.endsWith('.plist') ||
    m === 'application/xml' ||
    m === 'text/xml' ||
    m === 'image/svg+xml'
  ) {
    return xml();
  }
  if (
    lower.endsWith('.py') ||
    lower.endsWith('.pyw') ||
    m === 'text/x-python' ||
    m === 'application/x-python'
  ) {
    return python();
  }
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.cjs') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.vue') ||
    lower.endsWith('.jsonc') ||
    m.includes('javascript') ||
    m.includes('typescript')
  ) {
    return javascript({
      typescript:
        lower.endsWith('.ts') ||
        lower.endsWith('.tsx') ||
        lower.endsWith('.vue') ||
        m.includes('typescript'),
      jsx: lower.endsWith('.jsx') || lower.endsWith('.tsx'),
    });
  }
  // YAML / TOML / shell / etc. — plain text with no dedicated package yet.
  return null;
}

/** Short label for the status bar (independent of whether highlight is on). */
export function languageLabelFor(
  name: string,
  mime?: string | null,
): string | null {
  const lower = name.toLowerCase();
  const m = (mime || '').split(';')[0]?.trim().toLowerCase() || '';
  if (lower.endsWith('.json') || m === 'application/json' || m.endsWith('+json')) {
    return 'JSON';
  }
  if (
    lower.endsWith('.md') ||
    lower.endsWith('.markdown') ||
    lower.endsWith('.mdown') ||
    m === 'text/markdown' ||
    m === 'text/x-markdown'
  ) {
    return 'Markdown';
  }
  if (lower.endsWith('.html') || lower.endsWith('.htm') || m === 'text/html') {
    return 'HTML';
  }
  if (
    lower.endsWith('.css') ||
    lower.endsWith('.scss') ||
    lower.endsWith('.less') ||
    m === 'text/css'
  ) {
    return 'CSS';
  }
  if (
    lower.endsWith('.xml') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.xsl') ||
    lower.endsWith('.plist') ||
    m === 'application/xml' ||
    m === 'text/xml' ||
    m === 'image/svg+xml'
  ) {
    return 'XML';
  }
  if (
    lower.endsWith('.py') ||
    lower.endsWith('.pyw') ||
    m === 'text/x-python' ||
    m === 'application/x-python'
  ) {
    return 'Python';
  }
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || m.includes('typescript')) {
    return 'TypeScript';
  }
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.cjs') ||
    lower.endsWith('.jsx') ||
    m.includes('javascript')
  ) {
    return 'JavaScript';
  }
  if (lower.endsWith('.vue')) return 'Vue';
  if (lower.endsWith('.jsonc')) return 'JSONC';
  return null;
}
