import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { DockerExecutor } from './docker-executor.ts';
import { JobQueue } from './queue.ts';
import { HttpError, RateLimiter, sendError } from './common.ts';
const token = process.env.WORKER_TOKEN || '';
if (token.length < 32) throw new Error('WORKER_TOKEN must contain at least 32 characters');
const executor = new DockerExecutor();
await executor.initialize(); // Fail closed: missing runsc/image never falls back to host Python.
const queue = new JobQueue((input, signal) => executor.run(input, signal));
const quota = new RateLimiter(30, 60 * 60000), daily = new RateLimiter(100,86400000), globalQuota = new RateLimiter(600,86400000,1);
const app = express();
app.disable('x-powered-by');
app.get('/health', (_req, res) => res.status(executor.healthy ? 200 : 503).json({ ready: executor.healthy }));
app.use((req, res, next) => {
  const actual = Buffer.from(String(req.headers.authorization || '')), expected = Buffer.from('Bearer ' + token);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return res.sendStatus(403);
  next();
});
app.use(express.json({ limit: '256kb' }));
app.use((req, _res, next) => {
  if (!/^[a-zA-Z0-9_-]{3,32}:[a-f0-9]{32}$/.test(String(req.headers['x-job-owner'] || ''))) return next(new HttpError(400, '账户标识错误。'));
  next();
});
app.post('/internal/jobs', (req, res, next) => {
  try {
    if (!executor.healthy) throw new HttpError(503, '隔离环境暂不可用。');
    const owner = String(req.headers['x-job-owner']), code = req.body?.code, apiKey = req.body?.apiKey;
    if (typeof code !== 'string' || !code.trim() || Buffer.byteLength(code) > 65536
      || typeof apiKey !== 'string' || Buffer.byteLength(apiKey) > 8192) throw new HttpError(400, '代码或密钥格式不合法。');
    if (!quota.take(owner)) throw new HttpError(429, '本账户已达到每小时 30 次运行额度。');
    if (!daily.take(owner) || !globalQuota.take('all')) throw new HttpError(429, '已达到试运行每日额度，请明天再试。');
    const job = queue.submit(owner, { code, apiKey });
    console.log(JSON.stringify({ event: 'job_accepted', id: job.id, owner }));
    res.status(202).json(job);
  } catch (error) { next(error); }
});
app.get('/internal/jobs/current', (req, res) => res.json({ job: queue.current(String(req.headers['x-job-owner'])) }));
app.get('/internal/jobs/:id', (req, res, next) => {
  try { res.json(queue.get(String(req.headers['x-job-owner']), String(req.params.id))); } catch (e) { next(e); }
});
app.delete('/internal/jobs/:id', (req, res, next) => {
  try { res.json(queue.cancel(String(req.headers['x-job-owner']), String(req.params.id))); } catch (e) { next(e); }
});
app.use((_req, res) => res.sendStatus(404));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => sendError(res, error));
const server = app.listen(7000, '0.0.0.0');
server.maxConnections = 64;
server.requestTimeout = 10000; server.headersTimeout = 10000;
let reaping = false;
const reaper = setInterval(() => {
  if (reaping) return;
  reaping = true;
  void executor.reapOrphans().catch(() => { executor.healthy = false; }).finally(() => { reaping = false; });
}, 30000);
const expire = setInterval(() => queue.expireQueued(), 1000);
async function shutdown() {
  clearInterval(reaper); clearInterval(expire); server.close();
  await queue.shutdown(); process.exit(0);
}
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
