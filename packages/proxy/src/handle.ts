import type { IncomingMessage, ServerResponse } from 'node:http';
import { FORWARD_REQUEST_HEADERS, SKIP_RESPONSE_HEADERS } from './headers.js';
import { formatUpstreamFetchError } from './upstreamError.js';
import { buildUpstreamUrl, resolveProxyTargetBase } from './upstream.js';

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export const TARGET_BASE_HEADER = 'x-webdav-target-base';

/** Handle one Node HTTP request as a WebDAV reverse proxy. */
export async function handleDavProxy(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const baseHeader = resolveProxyTargetBase(
    req.url || '/',
    req.headers[TARGET_BASE_HEADER],
  );
  if (!baseHeader) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Missing X-WebDAV-Target-Base');
    return;
  }

  let target: string;
  try {
    target = buildUpstreamUrl(req.url || '/', baseHeader);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(e instanceof Error ? e.message : String(e));
    return;
  }

  const method = req.method || 'GET';
  const body = !['GET', 'HEAD', 'OPTIONS'].includes(method)
    ? await readBody(req)
    : undefined;

  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (!value || !FORWARD_REQUEST_HEADERS.has(key)) continue;
    headers[key] = Array.isArray(value) ? value.join(', ') : value;
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method,
      headers,
      body: body && body.length > 0 ? new Uint8Array(body) : undefined,
    });
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(formatUpstreamFetchError(e));
    return;
  }

  const outHeaders: Record<string, string> = {};
  upstream.headers.forEach((value, key) => {
    if (!SKIP_RESPONSE_HEADERS.has(key.toLowerCase())) {
      outHeaders[key] = value;
    }
  });

  const buf = Buffer.from(await upstream.arrayBuffer());
  res.writeHead(upstream.status, outHeaders);
  res.end(buf);
}
