import test from 'node:test';
import assert from 'node:assert/strict';
import { executeBrowserPython } from '../src/services/browserPythonService.ts';
import { getBrowserMarketSnapshot } from '../src/services/browserMarketSnapshot.ts';
import type { IntradayMinutePoint, KlineBar } from '../src/types/stock.ts';
import { createPreviewHandler } from '../deploy/cloudflare-preview.ts';

const assets = { ASSETS: { fetch: async () => new Response('asset') } };
const proxyRequest = (url = 'https://api.quantdash.net/v1/klines', changes: any = {}) => new Request('https://preview.example/api/browser-python/http', {
  method: 'POST', headers: { Origin: 'https://preview.example', 'X-QuantDash-Client': 'browser-python', 'Content-Type': 'application/json', ...changes.headers },
  body: JSON.stringify({ method: 'GET', url, headers: { 'X-API-Key': 'private-key', Cookie: 'must-not-forward' }, ...changes.payload }),
});

test('browser data proxy forwards only fixed read APIs, preserves upstream auth errors and never caches keys', async () => {
  let calls = 0;
  const app = createPreviewHandler((async (url, init) => {
    calls++; assert.equal(String(url), 'https://api.quantdash.net/v1/klines'); assert.equal(init?.redirect, 'manual');
    const headers = new Headers(init?.headers); assert.equal(headers.get('X-API-Key'), 'private-key'); assert.equal(headers.has('Cookie'), false);
    return new Response('{"message":"invalid key"}', { status: 401 });
  }) as typeof fetch);
  for (let i = 0; i < 2; i++) {
    const response = await app.fetch(proxyRequest(), assets); assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const result = await response.json(); assert.equal(result.status, 401); assert.match(Buffer.from(result.body, 'base64').toString(), /invalid key/);
  }
  assert.equal(calls, 2);
});

test('browser data proxy refuses arbitrary destinations, writes, cross-origin requests, redirects and large responses', async () => {
  let calls = 0;
  const app = createPreviewHandler((async () => { calls++; return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254' } }); }) as typeof fetch);
  for (const url of ['http://127.0.0.1/', 'https://example.com/', 'https://api.quantdash.net/admin', 'https://evil@api.quantdash.net/v1/klines'])
    assert.equal((await app.fetch(proxyRequest(url), assets)).status, 403);
  assert.equal((await app.fetch(proxyRequest(undefined, { payload: { method: 'DELETE' } }), assets)).status, 403);
  assert.equal((await app.fetch(proxyRequest(undefined, { headers: { Origin: 'https://evil.example' } }), assets)).status, 403);
  assert.equal(calls, 0);
  assert.equal((await app.fetch(proxyRequest(), assets)).status, 403); assert.equal(calls, 1);
  const big = createPreviewHandler((async () => new Response(new Uint8Array(4 * 1024 * 1024 + 1))) as typeof fetch);
  assert.equal((await big.fetch(proxyRequest(), assets)).status, 502);
});

test('browser runs are cancelled and timed out by terminating their worker; a fresh worker handles the next run', async t => {
  const original = globalThis.Worker;
  const workers: any[] = [];
  class FakeWorker {
    terminated = false; onmessage: any; onerror: any; onmessageerror: any; payload: any;
    constructor() { workers.push(this); }
    postMessage(data: any) { this.payload = data; }
    terminate() { this.terminated = true; }
  }
  globalThis.Worker = FakeWorker as any;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const controller = new AbortController();
    const cancelled = executeBrowserPython('while True: pass', '', { signal: controller.signal });
    controller.abort(); assert.match((await cancelled).stdout[0], /停止/); assert.equal(workers[0].terminated, true);
    const timeout = executeBrowserPython('while True: pass');
    t.mock.timers.tick(120000); // Initialization does not consume execution time.
    workers[1].onmessage({ data: { type: 'running' } });
    t.mock.timers.tick(60001); assert.equal(workers[1].terminated, false);
    t.mock.timers.tick(119998); assert.equal(workers[1].terminated, false);
    t.mock.timers.tick(1);
    assert.match((await timeout).stdout[0], /3 分钟/); assert.equal(workers[1].terminated, true);
    const next = executeBrowserPython('print("中文")');
    workers[2].onmessage({ data: { type: 'result', result: { status: 'success', stdout: ['中文'], executionTimeMs: 1 } } });
    assert.equal((await next).stdout[0], '中文'); assert.equal(workers[2].terminated, true);
    assert.equal(workers[2].payload.code, 'print("中文")');
    const loadTimeout = executeBrowserPython('print(1)');
    t.mock.timers.tick(299999); assert.equal(workers[3].terminated, false);
    t.mock.timers.tick(1);
    const loadResult = await loadTimeout;
    assert.match(loadResult.stdout[0], /环境加载超时/);
    assert.equal(loadResult.errorCode, 'load_timeout');
    assert.equal(workers[3].terminated, true);
  } finally { globalThis.Worker = original; t.mock.timers.reset(); }
});

test('page snapshots use the active timeline and never manufacture candles or fall back to another period', () => {
  const bars = [{ date: '2026-10-21', close: 12, dataOrigin: 'market' }, { date: '2026-10-20', close: 99, dataOrigin: 'simulation' }] as KlineBar[];
  const minutes = [
    { time: '09:30', price: 10, volume: 100 },
    { time: '09:31', price: 11, volume: 0 },
    { time: '09:32', price: NaN, volume: 100 },
  ] as IntradayMinutePoint[];
  const snapshot = getBrowserMarketSnapshot('timeline', bars, minutes, '2026-10-21');
  assert.equal(snapshot.length, 2);
  assert.deepEqual(snapshot[0], { ...minutes[0], date: '2026-10-21' });
  assert.equal('open' in snapshot[0], false);
  assert.equal('close' in snapshot[0], false);
  assert.deepEqual(getBrowserMarketSnapshot('timeline', bars, []), []);
  assert.equal(getBrowserMarketSnapshot('1d', bars, minutes).length, 1);
  assert.deepEqual(getBrowserMarketSnapshot('1d', [], minutes), []);
  assert.equal(getBrowserMarketSnapshot('1m', Array(5001).fill(bars[0])).length, 5000);
});

