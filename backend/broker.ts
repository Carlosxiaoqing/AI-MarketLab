import dns from 'node:dns/promises';
import https from 'node:https';
import { BlockList, isIPv4 } from 'node:net';
import { HttpError, ByteBudget } from './common.ts';
export interface BrokerRequest { method: string; url: string; headers?: Record<string, string>; body?: string }
const dailyBytes = new ByteBudget(2*1024*1024*1024);
const readPaths = new Set(['/v1/klines', '/v1/klines/batch', '/v1/klines/intraday',
  '/v1/klines/intraday/batch', '/v1/klines/ex-factors', '/v1/quotes', '/v1/depth', '/v1/depth/batch', '/v1/instruments']);
const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]] as const) blocked.addSubnet(net, bits, 'ipv4');
export function isPublicIPv4(address: string) { return isIPv4(address) && !blocked.check(address, 'ipv4'); }
export function validateBrokerRequest(raw: BrokerRequest) {
  if (!raw || typeof raw.url !== 'string' || raw.url.length > 16384) throw new HttpError(400, '网络请求格式错误。');
  const u = new URL(raw.url);
  if (u.origin !== 'https://api.quantdash.net' || u.username || u.password || u.hash || !readPaths.has(u.pathname)
    || !['GET', 'POST'].includes(raw.method)
    || (raw.method === 'POST' && !['/v1/quotes', '/v1/klines/batch', '/v1/klines/intraday/batch', '/v1/depth/batch'].includes(u.pathname)))
    throw new HttpError(403, '在线环境只开放 QuantDash 行情读取接口。');
  const body = Buffer.from(typeof raw.body === 'string' ? raw.body : '', 'base64');
  if (body.length > 256 * 1024 || (raw.method === 'GET' && body.length)) throw new HttpError(413, '网络请求内容过大。');
  const headers: Record<string, string> = { 'accept-encoding':'identity' };
  if (raw.headers && (typeof raw.headers !== 'object' || Object.keys(raw.headers).length > 64)) throw new HttpError(400, '请求头格式错误。');
  for (const [key, value] of Object.entries(raw.headers || {})) {
    if (typeof value !== 'string' || value.length > 8192 || /[\r\n]/.test(value)) throw new HttpError(400, '请求头格式错误。');
    if (['x-api-key', 'authorization', 'accept', 'content-type'].includes(key.toLowerCase())) headers[key.toLowerCase()] = value;
  }
  if (Buffer.byteLength(JSON.stringify(headers)) > 16384) throw new HttpError(413,'请求头过大。');
  if (body.length) headers['content-length'] = String(body.length);
  return { url: u, body, headers };
}
/** This broker runs outside the networkless sandbox. DNS is checked and pinned per request. */
export async function brokerFetch(raw: BrokerRequest, signal: AbortSignal,
  dependencies = { lookup:dns.lookup, request:https.request }) {
  if (!dailyBytes.take(0)) throw new HttpError(429,'Python 服务达到当日网络额度。');
  const { url, body, headers } = validateBrokerRequest(raw);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const addresses = await Promise.race([
    dependencies.lookup(url.hostname, { family:4,all:true }),
    new Promise<never>((_resolve,reject) => { timer = setTimeout(() => reject(new Error('DNS timeout')),3000); }),
  ]).finally(() => clearTimeout(timer));
  if (!addresses.length || addresses.some((item) => !isPublicIPv4(item.address))) throw new HttpError(403, '行情域名解析到了不允许的地址。');
  signal.throwIfAborted();
  return new Promise<{ status: number; headers: Record<string,string>; body: string; url: string }>((resolve, reject) => {
    const request = dependencies.request(url, { method: raw.method, headers, agent: false, family:4,
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      lookup: (_host, options, callback) => {
        if ((options as { all?: boolean }).all) (callback as any)(null,[addresses[0]]);
        else callback(null,addresses[0].address,4);
      } }, (response) => {
      // Redirects are deliberately not followed, including redirects to local/metadata hosts.
      if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') {
        response.destroy(); reject(new Error('Unexpected compressed response')); return;
      }
      const chunks: Buffer[] = []; let size = 0;
      response.on('data', (chunk: Buffer) => {
        if (!dailyBytes.take(chunk.length)) { response.destroy(new Error('Daily network budget exceeded')); return; }
        size += chunk.length;
        if (size > 8 * 1024 * 1024) response.destroy(new Error('HTTP response too large'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        if (response.statusCode! >= 300 && response.statusCode! < 400) return reject(new HttpError(403, '在线行情请求不支持跳转。'));
        const allowed: Record<string,string> = {};
        for (const key of ['content-type', 'retry-after']) if (typeof response.headers[key] === 'string') allowed[key] = response.headers[key];
        resolve({ status: response.statusCode || 502, headers: allowed, body: Buffer.concat(chunks).toString('base64'), url: url.href });
      });
    });
    request.on('error', reject); request.end(body);
  });
}
