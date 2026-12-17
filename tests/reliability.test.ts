import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewHandler } from '../deploy/cloudflare-preview.ts';
import { createOperationalMetrics } from '../deploy/operational-metrics.ts';
import { collectBrowserFiles, describePythonError, executionFailureSummary } from '../src/services/browserResultUtils.ts';
import { buildBrowserMarketContext, getBrowserMarketSnapshot } from '../src/services/browserMarketSnapshot.ts';
import { selectBrowserApiKey } from '../src/services/browserKeyPolicy.ts';
import { executeBrowserPython } from '../src/services/browserPythonService.ts';
import type { KlineBar } from '../src/types/stock.ts';

const assets = { ASSETS: { fetch: async () => new Response('asset') } };
const diagnostic = (payload: unknown, headers: Record<string, string> = {}) => new Request('https://preview.example/api/diagnostics', {
  method: 'POST', headers: { Origin: 'https://preview.example', 'X-QuantDash-Client': 'diagnostics', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload),
});
const event = { outcome: 'success', phase: 'execution', durationMs: 1234, initializationMs: 1000, errorCode: 'none' };
test('diagnostics accepts only bounded operational fields and never records code, key, message or URL', async () => {
  const logs: Record<string, unknown>[] = [];
  const app = createPreviewHandler((async () => { throw new Error('must not call upstream'); }) as typeof fetch, value => logs.push(value));
  assert.equal((await app.fetch(diagnostic(event), assets)).status, 200);
  assert.equal(logs.filter(log => log.event === 'python_run').length, 1);
  for (const extra of [{ code: 'private-code' }, { apiKey: 'private-key' }, { message: 'private-output' }, { url: 'https://private.example' }])
    assert.equal((await app.fetch(diagnostic({ ...event, ...extra }), assets)).status, 400);
  assert.equal((await app.fetch(diagnostic({ ...event, durationMs: -1 }), assets)).status, 400);
  assert.equal((await app.fetch(diagnostic(event, { Origin: 'https://other.example' }), assets)).status, 403);
  assert.equal((await app.fetch(diagnostic({ ...event, errorCode: 'private-key' }), assets)).status, 400);
  for (const field of ['outcome','phase','errorCode'])
    assert.equal((await app.fetch(diagnostic({ ...event, [field]: { toString: 'private-output' } }), assets)).status, 400);
  assert.equal(/private-|private\.example/.test(JSON.stringify(logs)), false);
});
test('diagnostic rate limiting gives a retry interval while summaries remain scoped to an isolate', async () => {
  const app = createPreviewHandler(fetch, () => {});
  for (let i = 0; i < 20; i++) assert.equal((await app.fetch(diagnostic(event), assets)).status, 200);
  const rejected = await app.fetch(diagnostic(event), assets);
  assert.equal(rejected.status, 429); assert.equal(rejected.headers.get('Retry-After'), '60');
});
test('operational metrics bound error samples and emit aggregate counts without request data', t => {
  let now = 0;
  const logs: Record<string, unknown>[] = [];
  t.mock.method(Date, 'now', () => now);
  const observe = createOperationalMetrics(log => logs.push(log));
  for (let i = 0; i < 20; i++) observe('market', 429, 5);
  assert.equal(logs.length, 5);
  now = 60001; observe('health', 200, 1);
  const summary = logs.find(log => log.event === 'request_summary' && log.group === 'market')!;
  assert.equal(summary.total, 20); assert.equal(summary.throttled, 20);
  assert.deepEqual(Object.keys(summary).sort(), ['event','releaseId','group','windowMs','total','errors','throttled','meanDurationMs'].sort());
});
test('download collection explains unsupported, count-limited and oversized files before reading them', () => {
  const sizes = new Map<string, number>([['00-large.xlsx', 10485761], ...Array.from({ length: 11 }, (_, i) => [String(i + 1).padStart(2, '0') + '.txt', 1] as [string, number]), ['private-key.bin', 1]]);
  const read: string[] = [];
  const result = collectBrowserFiles({
    readdir: () => ['.', '..', ...sizes.keys()],
    stat: path => ({ size: sizes.get(path.slice(6))!, mode: 1 }),
    isFile: () => true,
    readFile: path => { read.push(path); return new Uint8Array([1]); },
  }, 'private-key');
  assert.equal(result.files.length, 10); assert.equal(read.length, 10);
  assert.equal(read.some(path => path.includes('large') || path.includes('11.txt')), false);
  assert.match(result.warnings.join('\n'), /10 MiB/);
  assert.match(result.warnings.join('\n'), /最多提供 10 个/);
  assert.match(result.warnings.join('\n'), /\[KEY\]/);
  assert.equal(result.warnings.join('\n').includes('private-key'), false);
});
test('download collection enforces combined bytes, not only each file size', () => {
  let reads = 0;
  const result = collectBrowserFiles({
    readdir: () => ['a.txt','b.txt'], stat: () => ({ size: 6 * 1024 * 1024, mode: 1 }), isFile: () => true,
    readFile: () => { reads++; return new Uint8Array(6 * 1024 * 1024); },
  });
  assert.equal(reads, 1); assert.equal(result.files.length, 1); assert.match(result.warnings[0], /10 MiB/);
});
test('export context preserves provenance, stale state and market units with a safe local-date filename', () => {
  const stock = { name: 'Test/Stock', symbol: '600519.SH', market: 'CN' };
  const bars = [{ date: '2026-10-21', close: 10, dataOrigin: 'market', adjustment: 'none', volumeUnit: 'shares' }] as KlineBar[];
  const rows = getBrowserMarketSnapshot('1d', bars);
  const context = buildBrowserMarketContext(stock, '1d', rows, { source: '腾讯 K 线', stale: true, loadedAt: '2026-10-21T08:00:00Z' }, new Date('2026-10-21T16:05:00Z'));
  assert.equal(context.priceBasis, '不复权'); assert.equal(context.stale, true); assert.equal(context.volumeUnit, '股');
  assert.equal(context.currency, 'CNY'); assert.equal(context.timezone, 'Asia/Shanghai');
  assert.match(context.filename, /Test_Stock_600519\.SH_1d_20261022\.xlsx$/);
  assert.equal(context.rangeEnd, bars[0].date); assert.equal(context.source, '腾讯 K 线');
});
test('custom code needs opt-in and snapshot data never needs a key', () => {
  for (const tab of ['browser','sdk','requests','pandas_excel'] as const) for (const editing of [false,true]) {
    const local = !editing && tab === 'pandas_excel';
    assert.equal(selectBrowserApiKey(tab,editing,'private-key'),editing || local ? '' : 'private-key');
    assert.equal(selectBrowserApiKey(tab,editing,'private-key',true),local ? '' : 'private-key');
    assert.equal(selectBrowserApiKey(tab,editing,'private-key',false),'');
    assert.equal(selectBrowserApiKey(tab,editing,''),'');
  }
});

test('result handling redacts UI text without sending the redaction key to the worker', async () => {
  const original = globalThis.Worker;
  let worker: any;
  class FakeWorker {
    payload: any; terminated = false; onmessage: any; onerror: any; onmessageerror: any;
    constructor() { worker = this; }
    postMessage(payload: any) { this.payload = payload; }
    terminate() { this.terminated = true; }
  }
  globalThis.Worker = FakeWorker as any;
  try {
    const promise = executeBrowserPython('print(1)', '', { redactionKey: 'private-key' });
    assert.equal(worker.payload.apiKey, ''); assert.equal('redactionKey' in worker.payload, false);
    worker.onmessage({ data: { type: 'running' } });
    worker.onmessage({ data: { type: 'result', result: { status: 'success', stdout: ['private-key'],
      dataFrame: { columns: ['key'], rows: [['private-key']], totalRows: 1 }, warnings: ['private-key'],
      files: Array.from({length: 11}, () => ({ name: 'ok.txt', bytes: new Uint8Array([1]) })) } } });
    const result = await promise;
    assert.equal(result.stdout[0], '[KEY]'); assert.equal(result.dataFrame!.rows[0][0], '[KEY]');
    assert.equal(result.warnings![0], '[KEY]'); assert.equal(result.files, undefined);
    assert.ok(result.initializationTimeMs! >= 0); assert.equal(worker.terminated, true);
  } finally { globalThis.Worker = original; }
});
test('known Python error hints distinguish upstream authentication from arbitrary user text', () => {
  assert.match(describePythonError('requests.exceptions.HTTPError: 401 Client Error: Unauthorized'), /密钥/);
  assert.match(describePythonError('quantdash.RateLimitError: quota exceeded'), /额度/);
  assert.match(describePythonError("ModuleNotFoundError: No module named 'x'"), /软件包/);
  assert.equal(describePythonError('ValueError: my value was 401'), '');
});

test('execution failure summary surfaces the concrete reason instead of a bare 运行失败', () => {
  assert.equal(executionFailureSummary({ status: 'success', stdout: ['ok'] }), '');
  assert.equal(
    executionFailureSummary({ status: 'error', errorCode: 'load_timeout', stdout: ['Python 环境加载超时，请检查网络后重试。'] }),
    'Python 环境加载超时，请检查网络后重试。',
  );
  assert.equal(
    executionFailureSummary({ status: 'error', errorCode: 'python_error', stdout: ['Traceback (most recent call last):', 'ValueError: bad'], warnings: ['代码存在语法或缩进错误，请根据下方报错位置检查。'] }),
    '代码存在语法或缩进错误，请根据下方报错位置检查。',
  );
  assert.equal(
    executionFailureSummary({ status: 'error', errorCode: 'python_error', stdout: ['Traceback (most recent call last):', 'NameError: x'] }),
    '运行出错，请查看下方报错信息。',
  );
});
