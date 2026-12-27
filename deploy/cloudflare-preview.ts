import { validLabEvent } from './lab-events.ts';
import { Buffer } from 'node:buffer';
import { marketTarget } from '../backend/market-target.ts';
import { HttpError, RateLimiter, readBounded } from '../backend/common.ts';
import { createBrowserDataProxy } from './browser-data.ts';

import bundledChannels from './skill-channels.json';
import securityHeaders from './security-headers.json';
import { RELEASE_ID } from './release.ts';
import { createOperationalMetrics, parsePythonDiagnostic, type SafeLog, type MetricGroup } from './operational-metrics.ts';

type BoundWorker = { fetch(request: Request): Promise<Response> };
interface PreviewEnv { ASSETS: BoundWorker; RECAP?: BoundWorker }
const servicePaths = /^\/api\/(subscriptions\/(list|verify|confirm|update|delete|trial|cancel-trial)|admin\/(login|dashboard|logout|publish))$/;
const approvedHost = (url: URL) => url.origin === 'https://quantdash-marketlab.pages.dev'
  || ['127.0.0.1','localhost'].includes(url.hostname);

async function service(request:Request, binding:BoundWorker, path:string, body:string) {
  // Build a fresh internal request. Never forward arbitrary headers, URLs or query strings.
  const session = path.startsWith('/api/admin/') ? '__Host-qd-admin' : '__Host-qd-owner';
  const cookie=(request.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(session+'='));
  const headers=new Headers({'Content-Type':'application/json'});
  if(path!=='/api/lab-event'){
    headers.set('X-Lab-Address',request.headers.get('CF-Connecting-IP')||'unknown');
    if(cookie) headers.set('Cookie',cookie);
  }
  return binding.fetch(new Request('https://lab.internal'+path,{method:'POST',headers,body}));
}
const disabled = '此版本未启用账号登录和服务端 Python 执行；请在网页中使用浏览器本机运行。';
function secure(response: Response) {
  const headers = new Headers(response.headers);
  headers.set('X-QuantDash-Version', RELEASE_ID);
  headers.set('X-QuantDash-Handler', 'worker');
  for (const [key, value] of Object.entries(securityHeaders)) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}
function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

// Preview limits and cache are per Worker isolate, not global production quotas.
export function createPreviewHandler(fetcher: typeof fetch = fetch, log: SafeLog = event => console.log(JSON.stringify(event))) {
  let catalog = bundledChannels, expires = 0;
  async function channels() {
    if (Date.now() < expires) return catalog;
    expires = Date.now() + 60000;
    try {
      const res = await fetcher('https://raw.githubusercontent.com/quantdash-net/quantdash-skills/main/channels.json',
        { redirect: 'error', signal: AbortSignal.timeout(4000) });
      if (!res.ok) return catalog;
      const data = JSON.parse((await readBounded(res, 8192)).toString('utf8'));
      for (const key of ['tencent', 'clawhub']) {
        const entries = data[key];
        if (!entries || Array.isArray(entries) || typeof entries !== 'object' ||
          !Object.entries(entries).every(([k,v]) => /^[a-z0-9-]+$/.test(k) && typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v))) return catalog;
      }
      catalog = { tencent: data.tencent, clawhub: data.clawhub };
      expires = Date.now() + 300000;
    } catch {}
    return catalog;
  }
  const observe = createOperationalMetrics(log);
  const observedFetcher: typeof fetch = async (input, init) => {
    const start = Date.now(), url = new URL(input instanceof Request ? input.url : String(input));
    const group = url.hostname === 'api.quantdash.net' ? 'upstream-sdk' : 'upstream-public';
    try { const response = await fetcher(input, init); observe(group, response.status, Date.now() - start); return response; }
    catch (error) { observe(group, 502, Date.now() - start); throw error; }
  };
  const browserData = createBrowserDataProxy(observedFetcher);
  const webMarket = createBrowserDataProxy(observedFetcher, 'web-market');
  const diagnosticClients = new RateLimiter(20, 60000, 5000), diagnosticTotal = new RateLimiter(120, 60000, 1);
  const eventClients = new RateLimiter(60, 60000, 5000), eventTotal = new RateLimiter(1200, 60000, 1);
  const labClients = new RateLimiter(60,60000,5000), labTotal = new RateLimiter(600,60000,1);
  const clients = new RateLimiter(900, 60000, 5000);
  const upstreamRate = new RateLimiter(240, 60000, 1);
  const cache = new Map<string, { data: Buffer; expires: number }>();
  const pending = new Map<string, Promise<Buffer>>();
  let cacheBytes = 0;
  async function quote(raw: string) {
    const target = marketTarget(raw), key = target.url.href;
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.data;
    if (pending.has(key)) return pending.get(key)!;
    if (pending.size >= 8 || !upstreamRate.take('all')) throw new HttpError(429, '测试版行情查询繁忙，请稍后再试。');
    const task = (async () => {
      const response = await observedFetcher(target.url, {
        // Workers requires manual redirects; !response.ok rejects every 3xx without following it.
        redirect: 'manual', signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': 'Mozilla/5.0 QuantDash-Web-Preview', ...(target.referer ? { Referer: target.referer } : {}) },
      });
      if (!response.ok) { await response.body?.cancel(); throw new HttpError(502, '行情来源暂不可用。'); }
      let data = await readBounded(response, 2 * 1024 * 1024);
      if (!data.length) throw new HttpError(502, '行情来源返回空数据。');
      if (target.url.hostname === 'qt.gtimg.cn') data = Buffer.from(new TextDecoder('gb18030').decode(data));
      if (cached) { cache.delete(key); cacheBytes -= cached.data.length; }
      while (cache.size && (cacheBytes + data.length > 8 * 1024 * 1024 || cache.size >= 128)) {
        const oldest = cache.keys().next().value!;
        cacheBytes -= cache.get(oldest)!.data.length; cache.delete(oldest);
      }
      cache.set(key, { data, expires: Date.now() + Math.max(target.ttl, 15000) }); cacheBytes += data.length;
      return data;
    })();
    pending.set(key, task);
    try { return await task; } finally { pending.delete(key); }
  }
  const handle = async (request: Request, env: PreviewEnv): Promise<Response> => {
      try {
        const url = new URL(request.url), path = url.pathname;
        if (url.href.length > 4096) throw new HttpError(414, '请求地址过长。');
        if (path.startsWith('/api/admin/') || path.startsWith('/api/subscriptions/')) {
          const reject = (error:string,status:number)=>secure(json({error},status));
          if(!servicePaths.test(path)||url.search||!approvedHost(url))return reject('无效的服务地址。',404);
          if(request.method!=='POST'||request.headers.get('Origin')!==url.origin||
            request.headers.get('X-QuantDash-Client')!=='lab'||
            request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')
            return reject('请求来源或格式无效，请刷新重试。',403);
          if(!env.RECAP)return reject('此环境未连接托管服务，请稍后重试。',503);
          if(!labClients.take(request.headers.get('CF-Connecting-IP')||'unknown') || !labTotal.take('all'))return reject('请求频繁，请稍后再试。',429);
          // Authenticate before accepting the larger report payload.
          if(path==='/api/admin/publish'){
            const auth=await service(request,env.RECAP,'/api/admin/authenticated','{}');
            if(!auth.ok)return secure(auth);
            await auth.body?.cancel();
          }
          let raw:string;
          try {
            const limit=path==='/api/admin/publish'?9*1024*1024:2048;
            raw=(await readBounded(new Response(request.body),limit)).toString('utf8');
            JSON.parse(raw);
          } catch {return reject('内容过长或格式不正确。',400);}
          try { return secure(await service(request,env.RECAP,path,raw)); }
          catch { return reject('服务暂不可用，请稍后再试。',503); }
        }
        if (path === '/api/lab-event') {
          if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin || request.headers.get('X-QuantDash-Client') !== 'lab') throw new HttpError(403, 'Invalid event');
          if (!eventClients.take(request.headers.get('CF-Connecting-IP') || 'unknown') || !eventTotal.take('all')) throw new HttpError(429, 'Slow down');
          if (request.headers.get('DNT') === '1' || request.headers.get('Sec-GPC') === '1') return secure(json({ok:true}));
          let event: string;
          try { event = (await readBounded(new Response(request.body), 96)).toString('utf8'); }
          catch { throw new HttpError(400, 'Invalid event'); }
          if (!validLabEvent(event)) throw new HttpError(400, 'Unknown event');
          log({lab:event});
          if(env.RECAP && approvedHost(url)){
            try { return secure(await service(request,env.RECAP,path,JSON.stringify({event}))); }
            catch { return secure(json({ok:false},503)); }
          }
          return secure(json({ok:true}));
        }
        if (path === '/api/diagnostics') {
          if (request.method !== 'POST') throw new HttpError(405, '诊断仅支持 POST。');
          if (request.headers.get('Origin') !== url.origin || request.headers.get('X-QuantDash-Client') !== 'diagnostics')
            throw new HttpError(403, '请求来源未通过校验。');
          if (!diagnosticClients.take(request.headers.get('CF-Connecting-IP') || 'unknown') || !diagnosticTotal.take('all'))
            throw new HttpError(429, '诊断请求过于频繁。');
          let raw: unknown;
          try { raw = JSON.parse((await readBounded(new Response(request.body), 2048)).toString('utf8')); }
          catch { throw new HttpError(400, '诊断格式错误。'); }
          log(parsePythonDiagnostic(raw));
          return secure(json({ ok: true }));
        }
        if (path === '/api/browser-python/http') return secure(await browserData(request));
        if (path === '/api/market/http') return secure(await webMarket(request));
        if (path.startsWith('/api/auth/') && path !== '/api/auth/session'
          || path === '/api/jobs' || path.startsWith('/api/jobs/') || path === '/api/run-python')
          return secure(json({ status: 'error', stdout: [disabled], executionTimeMs: 0 }, 503));
        if (!['GET', 'HEAD'].includes(request.method)) throw new HttpError(405, '测试版仅支持只读访问。');
        if (path === '/api/skill-channels') return secure(json(await channels()));
        if (path === '/healthz') return secure(json({ status: 'ok', mode: 'web-preview', pythonExecution: true, executionLocation: 'browser', serverPythonExecution: false, releaseId: RELEASE_ID }));
        if (path === '/readyz') return secure(json({ ready: true, executionLocation: 'browser', serverPythonExecution: false, releaseId: RELEASE_ID }));
        if (path === '/api/config') return secure(json({ icpRecord: '', deployment: { mode: 'web-preview', pythonExecution: true, executionLocation: 'browser', serverPythonExecution: false, releaseId: RELEASE_ID } }));
        if (path === '/api/auth/session') return secure(json({ user: null }));
        if (path.startsWith('/api/')) {
          if (request.method !== 'GET') throw new HttpError(405, '行情接口仅支持 GET。');
          const origin = request.headers.get('Origin');
          if (origin && origin !== url.origin) throw new HttpError(403, '请求来源未通过校验。');
          if (!clients.take(request.headers.get('CF-Connecting-IP') || 'unknown')) throw new HttpError(429, '访问过于频繁，请稍后再试。');
          const data = await quote(path + url.search);
          return secure(new Response(new Uint8Array(data), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }));
        }
        return secure(await env.ASSETS.fetch(request));
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 502;
        const response = secure(json({ status: 'error', stdout: [error instanceof HttpError ? error.message : '行情服务暂不可用，请稍后重试。'], executionTimeMs: 0 }, status));
        if (status === 429) response.headers.set('Retry-After', '60');
        return response;
      }
  };
  return { async fetch(request: Request, env: PreviewEnv) {
    const started = Date.now(), path = new URL(request.url).pathname;
    const response = await handle(request, env);
    if (path.startsWith('/api/') || path === '/healthz' || path === '/readyz') {
      const group: MetricGroup = path === '/api/lab-event' || servicePaths.test(path) ? 'events' : path === '/api/diagnostics' ? 'diagnostics' : path === '/api/browser-python/http' ? 'sdk'
        : path.startsWith('/api/auth/') || path.startsWith('/api/jobs') || path === '/api/run-python' ? 'blocked-api'
        : path.startsWith('/api/') ? 'market' : 'health';
      observe(group, response.status, Date.now() - started);
    }
    return response;
  } };
}
export default createPreviewHandler();
