#!/usr/bin/env node
/**
 * Smoke-test: proxy PROPFIND against a live WebDAV server.
 * Usage: node scripts/smoke-dav.mjs [baseUrl]
 */
import http from 'node:http';
import { handleDavProxy } from '../packages/proxy/dist/index.js';
import { DAV_PROXY_PREFIX } from '../packages/platform-api/dist/index.js';

const TARGET = process.argv[2] || 'http://192.168.31.114:8080/';
const PROPFIND =
  '<?xml version="1.0"?><D:propfind xmlns:D="DAV:"><D:prop>' +
  '<D:resourcetype/><D:getcontentlength/><D:displayname/><D:getlastmodified/>' +
  '</D:prop></D:propfind>';

async function main() {
  const server = http.createServer((req, res) => {
    void handleDavProxy(req, res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  const res = await fetch(`http://127.0.0.1:${port}${DAV_PROXY_PREFIX}/`, {
    method: 'PROPFIND',
    headers: {
      Depth: '1',
      'Content-Type': 'application/xml',
      'X-WebDAV-Target-Base': TARGET,
    },
    body: PROPFIND,
  });

  const text = await res.text();
  console.log('status', res.status);
  if (res.status !== 207) {
    console.error(text.slice(0, 500));
    process.exit(1);
  }
  if (!text.includes('multistatus') && !text.includes('response')) {
    console.error('Unexpected body', text.slice(0, 300));
    process.exit(1);
  }
  console.log('proxy PROPFIND ok against', TARGET);
  console.log('body bytes', text.length);
  server.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
