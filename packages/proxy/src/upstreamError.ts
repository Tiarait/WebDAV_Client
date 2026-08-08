/**
 * Turn Node/undici `fetch` failures into a short English body for 502 responses.
 * Undici often only says "fetch failed" on the top error — the useful bit is in `.cause`.
 */
export function formatUpstreamFetchError(err: unknown): string {
  const bits: string[] = [];
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 6; depth++) {
    if (cur instanceof Error) {
      const code =
        typeof (cur as NodeJS.ErrnoException).code === 'string'
          ? (cur as NodeJS.ErrnoException).code
          : undefined;
      const msg = (cur.message || '').trim();
      if (code) bits.push(code);
      if (msg && msg.toLowerCase() !== 'fetch failed') bits.push(msg);
      else if (msg && !code) bits.push(msg);
      cur = cur.cause;
      continue;
    }
    bits.push(String(cur));
    break;
  }

  const unique: string[] = [];
  for (const b of bits) {
    const t = b.trim();
    if (!t) continue;
    if (unique.some((u) => u === t || u.includes(t) || t.includes(u))) continue;
    unique.push(t);
  }

  if (!unique.length) return 'upstream unreachable (fetch failed)';

  const joined = unique.join(' — ');
  // Prefer a clear lead-in when we only got a syscall code / connect line.
  if (/^E[A-Z]+/.test(unique[0]!) || /connect |getaddrinfo /i.test(joined)) {
    return `upstream unreachable: ${joined}`;
  }
  return joined;
}
