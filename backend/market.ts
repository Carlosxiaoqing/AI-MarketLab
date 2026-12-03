import { Router } from 'express';
import { HttpError, readBounded, sendError, RateLimiter, ByteBudget } from './common.ts';
const upstreamRate = new RateLimiter(2400,60000,1), dailyBytes = new ByteBudget(4*1024*1024*1024);
let activeUpstream = 0;
import { marketTarget, type Target } from './market-target.ts';
export { marketTarget } from './market-target.ts';
export function marketRouter(fetcher: typeof fetch = fetch) {
  const router = Router();
  const cache = new Map<string, { data: Buffer; expires: number }>();
  const pending = new Map<string, Promise<Buffer>>();
  let cacheBytes = 0;
  async function load(target: Target) {
    const key = target.url.href, cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.data;
    if (pending.has(key)) return pending.get(key)!;
    if (activeUpstream >= 12) throw new HttpError(503, '行情查询繁忙，请稍后重试。');
    if (!upstreamRate.take('all') || !dailyBytes.take(0)) throw new HttpError(429, '行情服务达到试运行流量额度，请稍后重试。');
    activeUpstream++;
    const task = (async () => {
      const response = await fetcher(target.url, { redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': 'Mozilla/5.0 QuantDash', ...(target.referer ? { Referer: target.referer } : {}) } });
      if (!response.ok) { await response.body?.cancel(); throw new HttpError(502, '行情来源暂不可用。'); }
      let data = await readBounded(response, 2 * 1024 * 1024, (size) => { if (!dailyBytes.take(size)) throw new HttpError(429,'行情服务达到当日流量额度。'); });
      if (target.url.hostname === 'qt.gtimg.cn') data = Buffer.from(new TextDecoder('gb18030').decode(data));
      if (!data.length) throw new HttpError(502, '行情来源返回空数据。');
      // Bound cache by both bytes and number of entries; never create synthetic market data.
      if (cached) { cache.delete(key); cacheBytes -= cached.data.length; }
      while (cache.size && (cacheBytes + data.length > 16 * 1024 * 1024 || cache.size >= 512)) {
        const oldest = cache.keys().next().value!;
        cacheBytes -= cache.get(oldest)!.data.length; cache.delete(oldest);
      }
      cache.set(key, { data, expires: Date.now() + target.ttl }); cacheBytes += data.length;
      return data;
    })();
    pending.set(key, task);
    try { return await task; } finally { pending.delete(key); activeUpstream--; }
  }
  router.use(async (req, res) => {
    try {
      if (req.method !== 'GET') throw new HttpError(405, '行情接口仅支持 GET。');
      const target = marketTarget(req.originalUrl);
      const data = await load(target);
      res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' }).send(data);
    } catch (error) { sendError(res, error); }
  });
  return router;
}
