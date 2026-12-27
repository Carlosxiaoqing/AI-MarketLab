import { Buffer } from 'node:buffer';
import { HttpError, RateLimiter, readBounded } from '../backend/common.ts';

const paths = new Set(['/v1/klines', '/v1/klines/batch', '/v1/klines/intraday', '/v1/klines/intraday/batch', '/v1/klines/ex-factors', '/v1/quotes', '/v1/depth', '/v1/depth/batch', '/v1/instruments']);
const postPaths = new Set(['/v1/quotes', '/v1/klines/batch', '/v1/klines/intraday/batch', '/v1/depth/batch']);
// This is a data proxy, never an execution endpoint. No credentials or responses are cached.
export function createBrowserDataProxy(fetcher: typeof fetch, client: 'browser-python' | 'web-market' = 'browser-python') {
  const limit = client === 'web-market' ? 240 : 60;
  const clients = new RateLimiter(limit, 60000, 5000);
  // Short-lived, isolate-local buckets. No credentials or fingerprints in logs or storage.
  const credentials = new RateLimiter(limit, 60000, 5000);
  const total = new RateLimiter(client === 'web-market' ? 2400 : 120, 60000, 1);
  let active = 0;
  return async (request: Request) => {
    if (request.method !== 'POST') throw new HttpError(405, '行情代理仅支持 POST。');
    if (request.headers.get('Origin') !== new URL(request.url).origin || request.headers.get('X-QuantDash-Client') !== client)
      throw new HttpError(403, '请求来源未通过校验。');
    if (active >= (client === 'web-market' ? 16 : 8) || !clients.take(request.headers.get('CF-Connecting-IP') || 'unknown') || !total.take('all'))
      throw new HttpError(429, '行情请求过于频繁，请稍后重试。');
    active++;
    try {
      let raw: any;
      try { raw = JSON.parse((await readBounded(new Response(request.body), 384 * 1024)).toString('utf8')); }
      catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, '行情请求格式错误。'); }
      if (!raw || typeof raw !== 'object') throw new HttpError(400, '行情请求格式错误。');
      if (typeof raw.url !== 'string' || raw.url.length > 8192) throw new HttpError(400, '行情地址格式错误。');
      const url = new URL(raw.url);
      if (url.origin !== 'https://api.quantdash.net' || url.username || url.password || url.hash || !paths.has(url.pathname)
        || !['GET', 'POST'].includes(raw.method) || raw.method === 'POST' && !postPaths.has(url.pathname))
        throw new HttpError(403, '仅开放 QuantDash 行情读取接口。');
      const body = Buffer.from(typeof raw.body === 'string' ? raw.body : '', 'base64');
      if (body.length > 256 * 1024 || raw.method === 'GET' && body.length) throw new HttpError(413, '请求内容过大。');
      if (!raw.headers || typeof raw.headers !== 'object' || Array.isArray(raw.headers) || Object.keys(raw.headers).length > 64)
        throw new HttpError(400, '请求头格式错误。');
      const headers = new Headers({ 'Accept-Encoding': 'identity' });
      for (const [key, value] of Object.entries(raw.headers)) {
        if (typeof value !== 'string' || value.length > 8192 || /[\r\n]/.test(value)) throw new HttpError(400, '请求头格式错误。');
        if (['x-api-key', 'authorization', 'content-type', 'accept'].includes(key.toLowerCase())) headers.set(key, value);
      }
      if (JSON.stringify([...headers]).length > 16384) throw new HttpError(413, '请求头过大。');
      if (client === 'web-market' && !headers.get('X-API-Key')?.trim()) throw new HttpError(401, '请设置 QuantDash 行情密钥。');
      const credential = headers.get('X-API-Key') || headers.get('Authorization')?.replace(/^Bearer +/i, '');
      if (credential) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(credential));
        if (!credentials.take(Buffer.from(digest).toString('hex'))) throw new HttpError(429, '该密钥请求过于频繁，请稍后重试。');
      }
      const response = await fetcher(url, { method: raw.method, headers, redirect: 'manual', signal: AbortSignal.timeout(20000), ...(body.length ? { body: new Uint8Array(body) } : {}) });
      if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); throw new HttpError(403, '行情请求不支持跳转。'); }
      const bytes = await readBounded(response, 4 * 1024 * 1024);
      return Response.json({ status: response.status, url: url.href, headers: { 'content-type': response.headers.get('Content-Type') || 'application/json', ...(response.headers.has('Retry-After') ? { 'retry-after': response.headers.get('Retry-After') } : {}) }, body: bytes.toString('base64') }, { headers: { 'Cache-Control': 'no-store' } });
    } finally { active--; }
  };
}
