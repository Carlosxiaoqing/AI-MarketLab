import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { type Target, sendRecap, validateTarget } from '../deploy/recap-channels.ts';

// Every request in this file terminates in a fixture, including failure cases.
const feishu = { channel: 'feishu', target: 'https://open.feishu.cn/open-apis/bot/v2/hook/fake-feishu', secret: 'fixture-sign' } as const;
const wecom = { channel: 'wecom', target: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=fake-wecom' } as const;
const weixin = { channel: 'weixin', target: 'SCT123TA-Fake_Key' } as const;
const message = 'QuantDash｜收盘摘要\n上涨 100 家，平盘 20 家，下跌 80 家';

test('recap validates provider-specific credentials, canonical form and signing mode before any send', async () => {
  for (const destination of [wecom, feishu, weixin]) {
    assert.deepEqual(validateTarget({ ...destination, target: ' ' + destination.target + ' ' }), destination);
  }
  assert.deepEqual(validateTarget({ ...weixin, target: 'SCT123456', secret: '' }), { channel: 'weixin', target: 'SCT123456' });
  const malformed = [
    { ...feishu, target: feishu.target.replace('https:', 'http:') },
    { ...feishu, target: feishu.target.replace('.cn/', '.cn@evil.invalid/') },
    { ...feishu, target: feishu.target.replace('.cn/', '.cn.evil.invalid/') },
    { ...feishu, target: feishu.target.replace('.cn/', '.cn:443/') },
    { ...feishu, target: feishu.target.replace('open.feishu.cn', '127.0.0.1') },
    { ...feishu, target: feishu.target + '/../../bad' },
    { ...feishu, target: feishu.target + '%2fsecret' },
    { ...feishu, target: feishu.target + '#fragment' },
    { ...feishu, secret: 'a\nb' }, { ...weixin, secret: 'invalid' },
    { ...wecom, target: wecom.target + '&key=evil' }, { ...wecom, target: feishu.target },
    { ...weixin, target: 'sctp123tSomething' }, { ...weixin, target: weixin.target + '?x=2' },
    { ...weixin, target: 'SCT123TA-private/dir' }, { ...weixin, channel: '__proto__' },
  ];
  let requests = 0;
  const stub: typeof fetch = async () => { requests++; return Response.json({ code: 0 }); };
  for (const input of malformed) {
    assert.throws(() => validateTarget(input), (error: Error) => !error.message.includes(input.target));
    assert.equal(await sendRecap(input as Target, message, stub), 'rejected');
  }
  assert.equal(await sendRecap(wecom, '量'.repeat(683), stub), 'rejected');
  assert.equal(await sendRecap(wecom, '', stub), 'rejected');
  assert.equal(requests, 0);
});

test('recap sends one JSON POST, including a verifiable Feishu signature only when enabled', async () => {
  const unsigned = { channel: feishu.channel, target: feishu.target };
  for (const destination of [wecom, feishu, weixin, unsigned]) {
    const seen: Request[] = [];
    const stub: typeof fetch = async (input, init) => {
      seen.push(new Request(input, init));
      return Response.json(destination === wecom ? { errcode: 0 } : destination === unsigned ? { StatusCode: 0 } : { code: 0 });
    };
    assert.equal(await sendRecap(destination, message, stub), 'sent');
    assert.equal(seen.length, 1);
    const req = seen[0];
    assert.equal(req.url, destination.channel === 'weixin'
      ? 'https://sctapi.ftqq.com/SCT123TA-Fake_Key.send' : destination.target);
    assert.equal(req.method, 'POST');
    assert.equal(req.redirect, 'manual');
    assert.equal(req.credentials, 'omit');
    assert.equal(req.headers.get('Content-Type'), 'application/json');
    assert.equal(req.headers.has('X-API-Key'), false);
    const body = await req.json();
    if (destination === wecom) assert.deepEqual(body, { msgtype: 'text', text: { content: message } });
    else if (destination === weixin) assert.deepEqual(body, { title: 'QuantDash｜A 股每日复盘', desp: message });
    else if (destination === unsigned) assert.deepEqual(body, { msg_type: 'text', content: { text: message } });
    else {
      assert(Math.abs(Number(body.timestamp) - Date.now() / 1000) < 3);
      const sign = createHmac('sha256', body.timestamp + '\n' + feishu.secret).update('').digest('base64');
      assert.deepEqual(body, { msg_type: 'text', content: { text: message }, timestamp: body.timestamp, sign });
    }
  }
});

test('recap refuses provider errors and never retries or echoes ambiguous responses', async () => {
  const deliveries = [
    [feishu, Response.json({ code: 11232, StatusCode: 0 }), 'rejected'],
    [wecom, Response.json({ code: 0 }), 'unknown'],
    [weixin, Response.json({ code: false }), 'unknown'],
    [weixin, Response.json({ code: '0' }), 'unknown'],
    [wecom, Response.json({ errcode: -1 }), 'rejected'],
    [feishu, new Response(null, { status: 302, headers: { Location: 'https://invalid.invalid/' } }), 'rejected'],
    [weixin, new Response(null, { status: 429 }), 'rejected'],
    [wecom, new Response(null, { status: 500 }), 'unknown'],
    [weixin, Response.json({ code: 0, body: 'x'.repeat(65537) }), 'unknown'],
    [feishu, new Response('unexpected'), 'unknown'],
    [feishu, null, 'unknown'],
  ] as const;
  for (const [destination, response, outcome] of deliveries) {
    let attempts = 0;
    assert.equal(await sendRecap(destination, message, async () => {
      attempts++;
      if (!response) throw new Error('Network failed: ' + feishu.target);
      return response;
    }), outcome);
    assert.equal(attempts, 1);
  }
});
