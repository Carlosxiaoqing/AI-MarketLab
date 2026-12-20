import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewHandler } from '../deploy/cloudflare-preview.ts';

const assets = { ASSETS: { async fetch() { return new Response('<!doctype html><title>QuantDash</title>', { headers: { 'Content-Type': 'text/html' } }); } } };
const request = (path: string, init?: RequestInit) => new Request('https://preview.example' + path, init);

test('preview serves assets with security headers, and never executes or logs in users', async () => {
  let upstream = 0;
  const app = createPreviewHandler((async () => { upstream++; throw new Error('unexpected upstream'); }) as typeof fetch);
  const page = await app.fetch(request('/'), assets);
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes('QuantDash'));
  assert.match(page.headers.get('Content-Security-Policy')!, /connect-src 'self'/);
  assert.equal(page.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal((await (await app.fetch(request('/healthz'), assets)).json()).executionLocation, 'browser');
  assert.equal((await (await app.fetch(request('/healthz'), assets)).json()).serverPythonExecution, false);
  assert.equal((await app.fetch(request('/readyz'), assets)).status, 200);
  for (const path of ['/api/auth/login', '/api/jobs', '/api/run-python', '/api/jobs/current']) {
    const response = await app.fetch(request(path, { method: 'POST', body: '{"code":"print(1)"}' }), assets);
    assert.equal(response.status, 503);
    assert.match((await response.json()).stdout[0], /未启用/);
  }
  assert.deepEqual(await (await app.fetch(request('/api/auth/session'), assets)).json(), { user: null });
  assert.equal(upstream, 0);
});

test('preview proxy converts Chinese GBK names once, coalesces requests and sends only fixed headers', async () => {
  let calls = 0;
  const app = createPreviewHandler((async (input, init) => {
    calls++;
    assert.equal(String(input), 'https://qt.gtimg.cn/q=sh600519');
    assert.equal(init?.redirect, 'manual');
    assert.equal(new Headers(init?.headers).has('Cookie'), false);
    assert.equal(new Headers(init?.headers).has('Authorization'), false);
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response(Buffer.concat([Buffer.from('v_sh600519="51~'), Buffer.from('b9f3d6ddc3a9cca8', 'hex'), Buffer.from('~600519~1337.37";')]));
  }) as typeof fetch);
  const responses = await Promise.all(Array.from({ length: 20 }, () => app.fetch(request('/api/quote/q=sh600519', { headers: { Cookie: 'private', Authorization: 'Bearer secret' } }), assets)));
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.equal((await response.text()).split('~')[1], '贵州茅台');
  }
  assert.equal(calls, 1);
  await app.fetch(request('/api/quote/q=sh600519'), assets);
  assert.equal(calls, 1);
});

test('preview never follows redirects to metadata or caches failed upstream replies', async () => {
  let calls = 0;
  const app = createPreviewHandler((async (_input, init) => {
    calls++;
    assert.equal(init?.redirect, 'manual');
    return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/' } });
  }) as typeof fetch);
  for (let attempt = 0; attempt < 2; attempt++)
    assert.equal((await app.fetch(request('/api/quote/q=sh600519'), assets)).status, 502);
  assert.equal(calls, 2);
});

test('preview refuses arbitrary proxy destinations, writes, cross-origin reads and oversized upstream data', async () => {
  let calls = 0;
  const app = createPreviewHandler((async () => { calls++; return new Response(new Uint8Array(2 * 1024 * 1024 + 1)); }) as typeof fetch);
  for (const path of ['/api/quote/q=sh600519?target=http://127.0.0.1', '/api/minute/anything', '/api/minute/appstock/app/minute/query?code=sh600519&url=http://169.254.169.254'])
    assert.ok((await app.fetch(request(path), assets)).status >= 400);
  assert.equal((await app.fetch(request('/api/quote/q=sh600519', { method: 'POST' }), assets)).status, 405);
  assert.equal((await app.fetch(request('/api/quote/q=sh600519', { headers: { Origin: 'https://other.example' } }), assets)).status, 403);
  assert.equal(calls, 0);
  const oversized = await app.fetch(request('/api/quote/q=sh600519'), assets);
  assert.equal(oversized.status, 502);
  assert.match((await oversized.json()).stdout[0], /大小限制/);
});

test('template execution records only supported template and source labels', async () => {
  const app = createPreviewHandler();
  const event = (body:string) => app.fetch(request('/api/lab-event', {method:'POST', headers:{Origin:'https://preview.example','X-QuantDash-Client':'lab'},body}),assets);
  assert.equal((await event('run.average.csdn')).status,200);
  for(const tool of ['migration','indicators','cases','screener','download','access']) assert.equal((await event('open.'+tool+'.github')).status,200);
  assert.equal((await event('run.average.unknown')).status,400);
  assert.equal((await event('run.average.csdn.extra')).status,400);
});

test('skill links use a fixed public source without passing user credentials', async () => {
  const approved = { tencent: { 'data-quality': '0.2.0' }, clawhub: {} };
  let calls = 0;
  const app = createPreviewHandler(async (url, init) => {
    calls++;
    assert.equal(url, 'https://raw.githubusercontent.com/quantdash-net/quantdash-skills/main/channels.json');
    assert.equal(init?.headers, undefined);
    return Response.json(approved);
  });
  for (let i=0;i<2;i++) {
    const response = await app.fetch(request('/api/skill-channels', {headers: {authorization:'test'}}), assets);
    assert.deepEqual(await response.json(), approved);
  }
  assert.equal(calls, 1);
});
