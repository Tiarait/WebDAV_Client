import type { EditorView } from '@codemirror/view';

/** Wrap the current selection (or insert a placeholder); toggles off if already wrapped. */
export function wrapSelection(
  view: EditorView,
  before: string,
  after = before,
  placeholder = 'text',
): void {
  const { state } = view;
  const sel = state.selection.main;
  const selected = state.sliceDoc(sel.from, sel.to);

  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    const inner = selected.slice(before.length, selected.length - after.length);
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: inner },
      selection: { anchor: sel.from, head: sel.from + inner.length },
    });
    view.focus();
    return;
  }

  if (sel.from >= before.length && sel.to + after.length <= state.doc.length) {
    const aroundFrom = sel.from - before.length;
    const aroundTo = sel.to + after.length;
    const around = state.sliceDoc(aroundFrom, aroundTo);
    if (around.startsWith(before) && around.endsWith(after)) {
      view.dispatch({
        changes: { from: aroundFrom, to: aroundTo, insert: selected },
        selection: {
          anchor: aroundFrom,
          head: aroundFrom + selected.length,
        },
      });
      view.focus();
      return;
    }
  }

  const inner = selected || placeholder;
  const insert = `${before}${inner}${after}`;
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: {
      anchor: sel.from + before.length,
      head: sel.from + before.length + inner.length,
    },
  });
  view.focus();
}

/** Prefix each selected line (or the current line); toggles the prefix off if present. */
export function prefixLines(view: EditorView, prefix: string): void {
  const { state } = view;
  const sel = state.selection.main;
  const fromLine = state.doc.lineAt(sel.from);
  const toLine = state.doc.lineAt(sel.to);
  let allPrefixed = true;
  for (let n = fromLine.number; n <= toLine.number; n++) {
    if (!state.doc.line(n).text.startsWith(prefix)) {
      allPrefixed = false;
      break;
    }
  }
  const changes: { from: number; to: number; insert: string }[] = [];
  for (let n = fromLine.number; n <= toLine.number; n++) {
    const line = state.doc.line(n);
    if (allPrefixed) {
      changes.push({
        from: line.from,
        to: line.from + prefix.length,
        insert: '',
      });
    } else if (!line.text.startsWith(prefix)) {
      changes.push({ from: line.from, to: line.from, insert: prefix });
    }
  }
  if (!changes.length) {
    view.focus();
    return;
  }
  view.dispatch({ changes });
  view.focus();
}

export function insertLink(view: EditorView): void {
  const { state } = view;
  const sel = state.selection.main;
  const selected = state.sliceDoc(sel.from, sel.to) || 'label';
  const insert = `[${selected}](url)`;
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: {
      anchor: sel.from + selected.length + 3,
      head: sel.from + selected.length + 6,
    },
  });
  view.focus();
}

export function insertFencedCode(view: EditorView): void {
  const { state } = view;
  const sel = state.selection.main;
  const selected = state.sliceDoc(sel.from, sel.to) || 'code';
  const insert = `\n\`\`\`\n${selected}\n\`\`\`\n`;
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: {
      anchor: sel.from + 5,
      head: sel.from + 5 + selected.length,
    },
  });
  view.focus();
}

const HEADING_RE = /^(#{1,6})\s+/;

/** Cycle heading level on the current line: none → # → ## → ### → none. */
export function cycleHeading(view: EditorView): void {
  const { state } = view;
  const sel = state.selection.main;
  const line = state.doc.lineAt(sel.head);
  const m = line.text.match(HEADING_RE);
  let next = '# ';
  let from = line.from;
  let to = line.from;
  if (m) {
    const level = m[1]!.length;
    to = line.from + m[0].length;
    next = level >= 3 ? '' : `${'#'.repeat(level + 1)} `;
  }
  const delta = next.length - (to - from);
  const newHead = Math.max(
    line.from + next.length,
    Math.min(sel.head + delta, line.to + delta),
  );
  view.dispatch({
    changes: { from, to, insert: next },
    selection: { anchor: newHead },
  });
  view.focus();
}
