export const FORWARD_REQUEST_HEADERS = new Set([
  'authorization',
  'accept',
  'depth',
  'content-type',
  'range',
  'if-none-match',
  'if-match',
  'if-modified-since',
  'if-unmodified-since',
  'overwrite',
  'destination',
  'translate',
]);

export const SKIP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailers',
  'upgrade',
  'proxy-authenticate',
  'proxy-authorization',
  'content-encoding',
  'content-length',
]);
