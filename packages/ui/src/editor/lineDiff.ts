export type DiffOp = 'same' | 'add' | 'del';

export interface DiffLine {
  op: DiffOp;
  text: string;
  /** 1-based line in "yours" (left); null for pure additions. */
  leftLine: number | null;
  /** 1-based line in "theirs" (right); null for pure deletions. */
  rightLine: number | null;
}

const MAX_DP = 2_500;

/**
 * Line-oriented LCS diff. Falls back to a coarse delete-all/add-all when
 * either side is huge (keeps the UI responsive).
 */
export function lineDiff(yours: string, theirs: string): DiffLine[] {
  const a = splitLines(yours);
  const b = splitLines(theirs);
  if (a.length === 0 && b.length === 0) return [];
  if (a.length * b.length > MAX_DP * MAX_DP || a.length > MAX_DP || b.length > MAX_DP) {
    return coarseDiff(a, b);
  }
  return lcsDiff(a, b);
}

export function diffStats(lines: DiffLine[]): { added: number; removed: number; same: number } {
  let added = 0;
  let removed = 0;
  let same = 0;
  for (const l of lines) {
    if (l.op === 'add') added += 1;
    else if (l.op === 'del') removed += 1;
    else same += 1;
  }
  return { added, removed, same };
}

function splitLines(s: string): string[] {
  if (!s) return [];
  return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

function coarseDiff(a: string[], b: string[]): DiffLine[] {
  const out: DiffLine[] = [];
  for (let i = 0; i < a.length; i++) {
    out.push({ op: 'del', text: a[i]!, leftLine: i + 1, rightLine: null });
  }
  for (let i = 0; i < b.length; i++) {
    out.push({ op: 'add', text: b[i]!, leftLine: null, rightLine: i + 1 });
  }
  return out;
}

function lcsDiff(a: string[], b: string[]): DiffLine[] {
  const n = a.length;
  const m = b.length;
  // dp[i][j] = LCS length of a[i..] and b[j..] — store only as Uint16 row-major
  const dp = new Uint16Array((n + 1) * (m + 1));
  const idx = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[idx(i, j)] =
        a[i] === b[j]
          ? (dp[idx(i + 1, j + 1)]! + 1) as number
          : Math.max(dp[idx(i + 1, j)]!, dp[idx(i, j + 1)]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: 'same', text: a[i]!, leftLine: i + 1, rightLine: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[idx(i + 1, j)]! >= dp[idx(i, j + 1)]!) {
      out.push({ op: 'del', text: a[i]!, leftLine: i + 1, rightLine: null });
      i += 1;
    } else {
      out.push({ op: 'add', text: b[j]!, leftLine: null, rightLine: j + 1 });
      j += 1;
    }
  }
  while (i < n) {
    out.push({ op: 'del', text: a[i]!, leftLine: i + 1, rightLine: null });
    i += 1;
  }
  while (j < m) {
    out.push({ op: 'add', text: b[j]!, leftLine: null, rightLine: j + 1 });
    j += 1;
  }
  return out;
}
