#!/usr/bin/env node
/**
 * Parse the live server's PROPFIND XML with core (needs DOMParser).
 */
import { DOMParser } from '@xmldom/xmldom';
import { parsePropfindXml } from '../packages/core/dist/index.js';

globalThis.DOMParser = DOMParser;

const TARGET = process.argv[2] || 'http://192.168.31.114:8080/';
const PROPFIND =
  '<?xml version="1.0"?><D:propfind xmlns:D="DAV:"><D:prop>' +
  '<D:resourcetype/><D:getcontentlength/><D:displayname/><D:getlastmodified/>' +
  '</D:prop></D:propfind>';

const res = await fetch(TARGET, {
  method: 'PROPFIND',
  headers: { Depth: '1', 'Content-Type': 'application/xml' },
  body: PROPFIND,
});
const xml = await res.text();
if (res.status !== 207) {
  console.error(res.status, xml.slice(0, 400));
  process.exit(1);
}

const listing = parsePropfindXml(TARGET, xml, TARGET);
console.log(
  'parsed',
  listing.items.map((i) => ({ name: i.name, path: i.path, isDir: i.isDir, size: i.size })),
);
if (!listing.items.some((i) => i.name === 'test' && i.isDir)) {
  console.error('expected folder "test"');
  process.exit(1);
}
if (!listing.items.some((i) => i.name === '1.svg' && !i.isDir)) {
  console.error('expected file "1.svg"');
  process.exit(1);
}
console.log('parse ok');
