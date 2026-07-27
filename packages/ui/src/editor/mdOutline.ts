export interface MdOutlineHeading {
  level: number;
  text: string;
  /** 1-based line number in the source. */
  line: number;
}

/**
 * Collect ATX headings (`#` … `######`) for the editor outline.
 * Skips fenced code so `#` inside fences is ignored.
 */
export function parseMdOutline(src: string, max = 200): MdOutlineHeading[] {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const out: MdOutlineHeading[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!m) continue;
    out.push({
      level: m[1]!.length,
      text: m[2]!.replace(/\s+#+\s*$/, '').trim() || tFallback(m[1]!.length),
      line: i + 1,
    });
    if (out.length >= max) break;
  }
  return out;
}

function tFallback(level: number): string {
  return `H${level}`;
}
