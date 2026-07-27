/** Pred search pattern compile (prefix / exact / glob / regex). */

export type SearchPattern = { type: string; re: RegExp };

export function compileSearchPattern(query: string): SearchPattern | null {
  const q = String(query || '').trim();
  if (!q) return null;

  const reWrap = q.match(/^\/(.+)\/([dgimsuvy]*)$/);
  if (reWrap) {
    try {
      return { type: 'regex', re: new RegExp(reWrap[1]!, reWrap[2]) };
    } catch {
      return null;
    }
  }

  const hasGlob = /[*?]/.test(q);
  const escaped = q
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');

  if (hasGlob) return { type: 'glob', re: new RegExp(`^${escaped}$`, 'i') };
  if (/\./.test(q)) return { type: 'exact', re: new RegExp(`^${escaped}$`, 'i') };
  return { type: 'prefix', re: new RegExp(`^${escaped}`, 'i') };
}

export function nameMatches(name: string, pattern: SearchPattern | null): boolean {
  if (!pattern) return true;
  return pattern.re.test(name);
}
