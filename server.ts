import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Auth } from './backend/auth.ts';
import { HttpError, RateLimiter, failure, readBounded, sendError } from './backend/common.ts';
import { marketRouter } from './backend/market.ts';
import { createBrowserDataProxy } from './deploy/browser-data.ts';
export interface ServerConfig {
  production: boolean; origin: string; secret: string; usersFile: string;
  workerUrl: string; workerToken: string; icpRecord?: string;
}
export function loadConfig(): ServerConfig {
  const production = process.env.NODE_ENV === 'production';
  const origin = process.env.APP_ORIGIN || 'http://localhost:3000';
  const parsed = new URL(origin);
  if (parsed.origin !== origin || (production && parsed.protocol !== 'https:')) throw new Error('APP_ORIGIN must be an exact HTTPS origin in production');
  const secret = process.env.SESSION_SECRET || (production ? '' : randomBytes(32).toString('hex'));
  const workerToken = process.env.WORKER_TOKEN || '';
  if (secret.length < 32 || (production && workerToken.length < 32)) throw new Error('SESSION_SECRET and WORKER_TOKEN must be strong random secrets');
  return { production, origin, secret, workerToken, workerUrl: process.env.WORKER_URL || '',
    usersFile: path.resolve(process.env.USERS_FILE || 'data/users.json'), icpRecord: process.env.ICP_RECORD || '' };
}
export function createApp(config: ServerConfig, workerFetch: typeof fetch = fetch, marketFetch: typeof fetch = fetch) {
  const app = express(), auth = new Auth(config);
  const globalRate = new RateLimiter(6000, 60000, 1), general = new RateLimiter(3600, 60000), submit = new RateLimiter(10, 60000), poll = new RateLimiter(120, 60000);
  app.disable('x-powered-by'); app.set('query parser', 'simple');
  if (config.production) app.set('trust proxy', 1); // Only Caddy publishes ports in the supplied deployment.
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cross-Origin-Opener-Policy': 'same-origin', 'X-Request-ID': randomUUID() });
    if (config.production) res.set('Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (req.path.startsWith('/api/')) {
      res.set('Cache-Control', 'no-store');
      if (req.originalUrl.length > 2048) return sendError(res, new HttpError(414, '请求地址过长。'));
      if (!globalRate.take('all') || !general.take(req.ip || 'unknown')) { res.set('Retry-After','60'); return sendError(res, new HttpError(429, '请求过于频繁，请稍后重试。')); }
      if (!['GET', 'HEAD'].includes(req.method)) {
        try {
          auth.checkOrigin(req);
          if (req.method !== 'DELETE' && !req.is('application/json')) throw new HttpError(415, '请使用 JSON 请求。');
        } catch (e) { return sendError(res, e); }
      }
    }
    next();
  });
  app.use(express.json({ limit: '256kb', strict: true }));
  const route = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
    (req: express.Request, res: express.Response, next: express.NextFunction) => { void fn(req, res).catch(next); };
  const webMarket = createBrowserDataProxy(marketFetch, 'web-market');
  app.post('/api/market/http', route(async (req, res) => {
    const response = await webMarket(new Request(config.origin + req.originalUrl, { method: 'POST',
      headers: { Origin: req.get('Origin') || '', 'X-QuantDash-Client': req.get('X-QuantDash-Client') || '',
        'CF-Connecting-IP': req.ip || 'unknown', 'Content-Type': 'application/json' }, body: JSON.stringify(req.body) }));
    res.status(response.status).set(Object.fromEntries(response.headers)).send(Buffer.from(await response.arrayBuffer()));
  }));
  async function worker(routePath: string, owner: string, method = 'GET', body?: unknown) {
    if (!config.workerUrl || config.workerToken.length < 32) throw new HttpError(503, 'Python 隔离运行服务尚未配置。');
    const response = await workerFetch(config.workerUrl + routePath, { method, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + config.workerToken, 'X-Job-Owner': owner, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = JSON.parse((await readBounded(response, 8 * 1024 * 1024)).toString('utf8'));
    if (!response.ok) throw new HttpError([400,401,403,404,409,413,429,503].includes(response.status) ? response.status : 503,
      Array.isArray(data.stdout) ? String(data.stdout[0]).slice(0,256) : '运行服务暂不可用。');
    return data;
  }
  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
  app.get('/readyz', route(async (_req, res) => {
    if (!config.workerUrl) throw new HttpError(503, '运行服务尚未配置。');
    const response = await workerFetch(config.workerUrl + '/health', { signal: AbortSignal.timeout(3000), redirect: 'error' });
    await response.body?.cancel();
    if (!response.ok) throw new HttpError(503, '隔离运行服务尚未就绪。');
    res.json({ ready: true });
  }));
  app.get('/api/config', (_req, res) => res.json({ icpRecord: config.icpRecord || '', trial: { onlineTarget: 20, pythonConcurrency: 2 } }));
  app.get('/api/auth/session', route(async (req, res) => {
    const session = await auth.session(req);
    res.json(session ? { user: session.u, csrf: session.csrf } : { user: null });
  }));
  app.post('/api/auth/login', route((req, res) => auth.login(req,res)));
  app.post('/api/auth/logout', route((req,res) => auth.logout(req,res)));
  app.post('/api/jobs', route(async (req, res) => {
    const session = await auth.require(req, true);
    if (!submit.take(req.ip || 'unknown')) throw new HttpError(429, '提交过于频繁，请稍后再试。');
    const code = req.body?.code, apiKey = req.body?.apiKey;
    if (typeof code !== 'string' || !code.trim()) throw new HttpError(400, '代码不能为空。');
    if (Buffer.byteLength(code) > 65536) throw new HttpError(413, '代码不能超过 64 KB。');
    if (typeof apiKey !== 'string' || Buffer.byteLength(apiKey) > 8192) throw new HttpError(400, 'API Key 格式错误。');
    const job = await worker('/internal/jobs', session.u+':'+session.rev, 'POST', { code, apiKey });
    console.log(JSON.stringify({ event: 'job_submitted', owner: session.u, id: job.id }));
    res.status(202).json(job);
  }));
  app.get('/api/jobs/current', route(async (req, res) => {
    const session = await auth.require(req);
    res.json(await worker('/internal/jobs/current', session.u+':'+session.rev));
  }));
  app.get('/api/jobs/:id', route(async (req, res) => {
    const session = await auth.require(req);
    if (!poll.take(session.u)) throw new HttpError(429, '任务查询过于频繁。');
    if (!/^[a-f0-9-]{36}$/.test(String(req.params.id))) throw new HttpError(404, '任务不存在。');
    res.json(await worker('/internal/jobs/' + req.params.id, session.u+':'+session.rev));
  }));
  app.delete('/api/jobs/:id', route(async (req, res) => {
    const session = await auth.require(req, true);
    if (!/^[a-f0-9-]{36}$/.test(String(req.params.id))) throw new HttpError(404, '任务不存在。');
    res.json(await worker('/internal/jobs/' + req.params.id, session.u+':'+session.rev, 'DELETE'));
  }));
  app.post('/api/run-python', (_req, res) => res.status(410).json(failure('请刷新页面，使用登录后的任务运行入口。')));
  for (const prefix of ['/api/quote', '/api/minute', '/api/suggest', '/api/kline', '/api/sina-kline']) app.use(prefix, marketRouter(marketFetch));
  app.use('/api', (_req, res) => sendError(res, new HttpError(404, '接口不存在。')));
  if (config.production) {
    app.use('/assets', express.static(path.resolve('dist/assets'), { immutable: true, maxAge: '1y', dotfiles: 'deny' }));
    app.get('*', (req, res) => {
      if (req.path !== '/' && path.extname(req.path)) return res.sendStatus(404);
      res.set('Cache-Control', 'no-cache').sendFile(path.resolve('dist/index.html'));
    });
  }
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ((error as { type?: string }).type === 'entity.too.large') return sendError(res, new HttpError(413,'请求内容过大。'));
    if (error instanceof SyntaxError) return sendError(res, new HttpError(400,'JSON 格式错误。'));
    sendError(res,error);
  });
  return app;
}
export async function startServer() {
  const config = loadConfig(), app = createApp(config);
  if (config.production && !fs.existsSync(path.resolve('dist/index.html'))) throw new Error('Missing production build: run npm run build');
  if (!config.production) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }
  const server = app.listen(Number(process.env.PORT || 3000), config.production ? '0.0.0.0' : '127.0.0.1', () => {
    console.log('QuantDash ' + (config.production ? 'production' : 'local development') + ' server ready');
  });
  server.maxConnections = 200;
  server.requestTimeout = 15000; server.headersTimeout = 10000; server.keepAliveTimeout = 5000;
  const stop = () => { server.close(); setTimeout(() => process.exit(1),10000).unref(); };
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  void startServer().catch(() => { console.error('Server startup failed; check environment and production build.'); process.exitCode = 1; });
}
