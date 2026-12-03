import test from "node:test";
import assert from "node:assert/strict";
import { asAShare, resolveAShareQuery, searchASharesInstant, searchASharesOnline } from "../../src/services/unusualActivityService";
import { mapEastmoneySuggestItem, parseEastmoneySuggest, searchStocksOnline } from "../../src/services/quantdashService";
import { marketTarget } from "../../backend/market-target.ts";
import type { StockSymbol } from "../../src/types/stock";

function stub(partial: Partial<StockSymbol> & Pick<StockSymbol, 'symbol' | 'name' | 'market'>): StockSymbol {
  return {
    pinyin: '', category: '', price: 0, change: 0, changePercent: 0, high: 0, low: 0,
    open: 0, prevClose: 0, volume: 0, amount: 0, turnoverRate: 0, peTTM: 0, pb: 0, marketCap: 0,
    ...partial,
  };
}

test("asAShare keeps classified A shares and drops B shares, HK and US", () => {
  assert.equal(asAShare(stub({ symbol: '600519.SH', name: '贵州茅台', market: 'CN' }))?.symbol, '600519.SH');
  assert.equal(asAShare(stub({ symbol: '300750.SZ', name: '宁德时代', market: 'CN' }))?.symbol, '300750.SZ');
  assert.equal(asAShare(stub({ symbol: '920001.BJ', name: '测试', market: 'CN' }))?.symbol, '920001.BJ');
  assert.equal(asAShare(stub({ symbol: '900901.SH', name: 'B股', market: 'CN' })), null);
  assert.equal(asAShare(stub({ symbol: '200001.SZ', name: 'B股', market: 'CN' })), null);
  assert.equal(asAShare(stub({ symbol: '00700.HK', name: '腾讯', market: 'HK' })), null);
  assert.equal(asAShare(stub({ symbol: 'AAPL', name: 'Apple', market: 'US' })), null);
});

test("resolveAShareQuery accepts common A-share code formats and rejects names that are not codes when unmatched", async () => {
  assert.deepEqual(await resolveAShareQuery('600519'), { symbol: '600519.SH', name: '600519' });
  assert.deepEqual(await resolveAShareQuery('sh600519'), { symbol: '600519.SH', name: 'sh600519' });
  await assert.rejects(() => resolveAShareQuery(''), /1 至 40/);
  await assert.rejects(() => resolveAShareQuery('900901.SH'), /暂不支持沪市 B 股/);
});

test("local A-share instant search can resolve a catalog name without a Key", () => {
  const rows = searchASharesInstant('贵州茅台');
  assert.ok(rows.some((row) => row.symbol === '600519.SH'));
  assert.equal(rows.every((row) => /\.(SH|SZ|BJ)$/.test(row.symbol)), true);
});


test("local instant search does not include 华创, so typeahead must use the public suggest API", () => {
  assert.equal(searchASharesInstant('华创').length, 0);
});

test("mapEastmoneySuggestItem assigns SH, SZ and BJ suffixes from QuoteID and board name", () => {
  assert.equal(mapEastmoneySuggestItem({ Code: '600155', Name: '华创云信', QuoteID: '1.600155', SecurityTypeName: '沪A', MktNum: '1' })?.symbol, '600155.SH');
  assert.equal(mapEastmoneySuggestItem({ Code: '000001', Name: '平安银行', QuoteID: '0.000001', SecurityTypeName: '深A', MktNum: '0' })?.symbol, '000001.SZ');
  assert.equal(mapEastmoneySuggestItem({ Code: '830799', Name: '北交所测试', QuoteID: '0.830799', SecurityTypeName: '京A', MktNum: '90' })?.symbol, '830799.BJ');
  assert.equal(mapEastmoneySuggestItem({ Code: '00700', Name: '腾讯控股', SecurityTypeName: '港股', MktNum: '116' })?.symbol, '00700.HK');
});

test("parseEastmoneySuggest keeps named A-share rows from an Eastmoney payload", () => {
  const rows = parseEastmoneySuggest({
    QuotationCodeTable: {
      TotalCount: 51,
      Data: [
        { Code: '600155', Name: '华创云信', QuoteID: '1.600155', SecurityTypeName: '沪A', MktNum: '1', Classify: 'AStock' },
        { Code: '600155', Name: '重复', QuoteID: '1.600155', SecurityTypeName: '沪A', MktNum: '1' },
      ],
    },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].symbol, '600155.SH');
  assert.equal(rows[0].name, '华创云信');
});

test("searchASharesOnline reuses public suggest results without a Key", async () => {
  const original = globalThis.fetch;
  let requested = '';
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requested = String(input);
    return Response.json({
      QuotationCodeTable: {
        TotalCount: 51,
        Data: [
          { Code: '600155', Name: '华创云信', PinYin: 'HCYX', QuoteID: '1.600155', SecurityTypeName: '沪A', MktNum: '1', Classify: 'AStock' },
          { Code: '301004', Name: '测试创业板', QuoteID: '0.301004', SecurityTypeName: '创业板', MktNum: '0', Classify: 'AStock' },
        ],
      },
    });
  }) as typeof fetch;
  try {
    const rows = await searchASharesOnline('华创测试名');
    assert.match(requested, /\/api\/suggest\/api\/suggest\/get\?/);
    assert.match(requested, /count=15/);
    assert.equal(requested.includes('Key'), false);
    assert.ok(rows.some((row) => row.symbol === '600155.SH' && row.name === '华创云信'));
    assert.ok(rows.every((row) => /\.(SH|SZ|BJ)$/.test(row.symbol)));
  } finally {
    globalThis.fetch = original;
  }
});

test("failed name suggest does not cache a dummy symbol that would hide later typeahead", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
  try {
    const rows = await searchStocksOnline('华创不会命中目录');
    assert.deepEqual(rows, []);
  } finally {
    globalThis.fetch = original;
  }
});

test("suggest market target accepts count 1-20 and still allows the legacy two-parameter URL", () => {
  const withCount = marketTarget('/api/suggest/api/suggest/get?input=%E5%8D%8E%E5%88%9B&type=14&count=15');
  assert.equal(withCount.url.origin, 'https://searchapi.eastmoney.com');
  assert.equal(withCount.url.pathname, '/api/suggest/get');
  assert.equal(withCount.url.searchParams.get('count'), '15');
  const legacy = marketTarget('/api/suggest/api/suggest/get?input=%E5%8D%8E%E5%88%9B&type=14');
  assert.equal(legacy.url.searchParams.get('count'), null);
  assert.throws(() => marketTarget('/api/suggest/api/suggest/get?input=%E5%8D%8E%E5%88%9B&type=14&count=99'));
  assert.throws(() => marketTarget('/api/suggest/api/suggest/get?input=%E5%8D%8E%E5%88%9B&type=14&token=abc'));
});

test("mapEastmoneySuggestItem drops bonds and NEEQ rows but keeps A shares", () => {
  assert.equal(mapEastmoneySuggestItem({ Code: '240885', Name: '24华创01', QuoteID: '1.240885', SecurityTypeName: '债券', MktNum: '1' }), null);
  assert.equal(mapEastmoneySuggestItem({ Code: '832077', Name: '华创合成', QuoteID: '0.832077', SecurityTypeName: '三板', MktNum: '0' }), null);
  assert.equal(mapEastmoneySuggestItem({ Code: '002371', Name: '北方华创', QuoteID: '0.002371', SecurityTypeName: '深A', MktNum: '0', Classify: 'AStock' })?.symbol, '002371.SZ');
});
