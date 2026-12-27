import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { extractRecap, loadRecap } from '../deploy/recap-data.ts';

const day = '2026-12-25';
const now = Date.parse(day + 'T18:30:00+08:00');
const prior = Date.parse('2026-12-24T00:00:00+08:00');
const current = prior + 86400000;
function batch() {
  return { code: 0, data: {
    '000001.SH': { timestamp: [prior, current], close: [4000, 4020], amount: [3e9, 4e9] },
    '399001.SZ': { timestamp: [current, prior], close: [11000, 11000], amount: [5e9, 7e9] },
    '399006.SZ': { timestamp: [prior, current], close: [3500, 3465], amount: [1e9, 2e9] },
  }};
}

test('automatic recap checks the site credential and trading date before the single market request', async () => {
  const requests: Request[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    requests.push(new Request(input, init));
    return Response.json(batch());
  };
  assert.equal(await loadRecap(day, fetcher, '', now), null);
  assert.equal(await loadRecap(day, fetcher, 'fixture', now - 4 * 3600000), null);
  assert.equal(await loadRecap(day, fetcher, 'fixture', now + 24 * 3600000), null);
  assert.equal(await loadRecap('2026-12-26', fetcher, 'fixture', now + 24 * 3600000), null);
  assert.equal(requests.length, 0);
  const text = await loadRecap(day, fetcher, 'fixture', now);
  assert(text);
  assert.match(text, /上证指数 4020.00 点（\+0.50%）/);
  assert.match(text, /深证成指 11000.00 点（\+0.00%）/);
  assert.match(text, /创业板指 3465.00 点（-1.00%）/);
  assert.match(text, /沪深成交 90.00 亿元/);
  assert(!text.includes('fixture'));
  assert.equal(requests.length, 1);
  const [req] = requests;
  const url = new URL(req.url);
  assert.equal(url.origin + url.pathname, 'https://api.quantdash.net/v1/klines/batch');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    symbols: '000001.SH,399001.SZ,399006.SZ', count: '2', adjust: 'none', period: '1d',
  });
  assert.equal(req.headers.get('X-API-Key'), 'fixture');
  assert.equal(req.redirect, 'manual');
});

test('missing, duplicate, future and inconsistent index bars or upstream errors cannot become a recap', async () => {
  const data = batch();
  const index = data.data['000001.SH'];
  for (const edit of [
    { timestamp: [prior, prior] }, { timestamp: [current, current] }, { timestamp: [prior, now + 1] },
    { timestamp: [prior - 86400000, current] }, { close: [4000, -1] }, { close: [4000, 'PRIVATE'] },
    { amount: [0, 1] }, { amount: [1] },
  ]) {
    assert.equal(await loadRecap(day, async () => Response.json({
      ...data, data: { ...data.data, '000001.SH': { ...index, ...edit } },
    }), 'key', now), null);
  }
  for (const response of [
    Response.json({ ...data, code: 403 }), Response.json({ data: {} }), Response.json(data, { status: 401 }),
    new Response(null, { status: 302, headers: { Location: 'https://invalid.invalid/' } }),
    Response.json({ ...data, other: 'x'.repeat(65536) }), null,
  ]) {
    assert.equal(await loadRecap(day, async () => {
      if (!response) throw new Error('test');
      return response;
    }, 'key', now), null);
  }
});

// Structure matches the CLI's v0.2.5 digest fixture. No report prose or links
// should ever be included in a subscriber's message.
const report = [
  '# A 股收盘笔记｜2026-12-25　星期五', 'market-report v0.2.5', '正文 PRIVATE',
  '沪深两市成交 12,345.67 亿元。沪深北 5,423 只有效股票中，1,300 只高开，920 只高开后收跌。个股涨跌幅中位数为 +0.31%。',
  '## 一　指数与日内走势', '## 二　成交与市场广度', '### 个股涨跌分布',
  '上涨 3000 家，平盘 23 家，下跌 2400 家。990 家收盘低于开盘，1200 家低开后收涨。',
  '## 三　市值风格与成交集中度', '## 四　行业与题材', '## 五　消息面｜当日要闻与市场影响',
  '## 六　短线情绪', '触及涨停 100 家，收盘封住 90 家，炸板 10 家，炸板率 10.0%。跌停 4 家，触及跌停后收回 3 家。',
  '## 七　下个交易日观察｜2026-12-28', ...'ABCDEFG'.split('').map(letter => '## 附录 ' + letter + '　名单'),
  '## 数据来源及口径', 'QuantDash · CN_Stock、标的限价、未复权日线及分钟线。北京时间。数据采样 2026-12-25T16:22:55+08:00。快照 5500 行，有效 5423 家，限价缺失或冲突 0 家。',
  '## 题材逐股清单', '## 标签资料', '[〔1〕600001.SH 所属板块](https://private.invalid/tags)\n',
].join('\n\n');

test('trusted same-day Markdown is reduced to a numeric digest, including CRLF input', () => {
  const text = extractRecap(day, report, now);
  assert(text);
  assert.match(text, /12,345.67 亿元/);
  assert.match(text, /上涨 3000 家/);
  assert.match(text, /16:22/);
  assert.doesNotMatch(text, /private|600001|https:/i);
  assert.equal(extractRecap(day, report.replaceAll('\n', '\r\n'), now), text);
});

test('reject demonstrations, drafts, stale times, inconsistent figures and duplicate summary lines', () => {
  const demo = readFileSync(new URL('../public/review/sample.md', import.meta.url), 'utf8');
  assert.equal(extractRecap('2025-03-21', demo, Date.parse('2025-03-21T17:00:00+08:00')), null);
  for (const [from, to] of [
    ['星期五', '星期六'], ['v0.2.5', 'v0.2.4'], ['PRIVATE', '草稿'], ['PRIVATE', '合成数据'],
    ['PRIVATE', 'DEMO'], ['T16:22', 'T20:22'], ['T16:22', 'T14:55'], ['25T16', '24T16'],
    ['上涨 3000', '上涨 3001'], ['炸板 10', '炸板 9'], ['10.0%', '12.0%'], ['5500 行', '5400 行'],
    ['12,345.67', '0.00'], ['## 标签资料', '缺失'], ['## 附录 A', '## 附录 B'],
    ['正文 PRIVATE', report.split('\n\n')[3]],
  ]) assert.equal(extractRecap(day, report.replace(from, to), now), null, from + ' -> ' + to);
});
