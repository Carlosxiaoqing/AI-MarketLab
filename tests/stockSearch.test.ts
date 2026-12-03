import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_SUPPORTED_STOCKS,
  uniqueStocksBySymbol,
  rankSearchResults,
  searchStocksInstant,
  searchStocksOnline,
} from "../src/services/quantdashService";
import type { StockSymbol } from "../src/types/stock";

function stub(partial: Partial<StockSymbol> & Pick<StockSymbol, 'symbol' | 'name' | 'market'>): StockSymbol {
  return {
    pinyin: '', category: '', price: 0, change: 0, changePercent: 0, high: 0, low: 0,
    open: 0, prevClose: 0, volume: 0, amount: 0, turnoverRate: 0, peTTM: 0, pb: 0, marketCap: 0,
    ...partial,
  };
}

function symbols(rows: StockSymbol[]): string[] {
  return rows.map((row) => row.symbol);
}

test("supported catalog no longer lists NVIDIA and Apple twice", () => {
  const nvda = ALL_SUPPORTED_STOCKS.filter((s) => s.symbol.toUpperCase() === 'NVDA');
  const aapl = ALL_SUPPORTED_STOCKS.filter((s) => s.symbol.toUpperCase() === 'AAPL');
  assert.equal(nvda.length, 1);
  assert.equal(aapl.length, 1);
  assert.equal(uniqueStocksBySymbol(ALL_SUPPORTED_STOCKS).length, ALL_SUPPORTED_STOCKS.length);
});

test("instant search for 华东 does not fall back to the popular US catalog", () => {
  const rows = searchStocksInstant('华东');
  assert.equal(rows.length, 0);
  assert.equal(rows.some((row) => row.symbol === 'NVDA' || row.symbol === 'AAPL'), false);
});

test("instant search for 苹果 returns Apple once, not a duplicated default", () => {
  const rows = searchStocksInstant('苹果');
  assert.equal(rows.filter((row) => row.symbol === 'AAPL').length, 1);
  assert.equal(rows[0]?.symbol, 'AAPL');
});

test("rankSearchResults puts typed name matches ahead of pinned popular US names", () => {
  const ranked = rankSearchResults('华东', [
    stub({ symbol: 'NVDA', name: '英伟达 (NVIDIA)', market: 'US' }),
    stub({ symbol: 'AAPL', name: '苹果 (Apple)', market: 'US' }),
    stub({ symbol: 'NVDA', name: '英伟达 (NVIDIA)', market: 'US' }),
    stub({ symbol: 'AAPL', name: '苹果 (Apple)', market: 'US' }),
    stub({ symbol: '8110.SZ', name: '华东', market: 'CN' }),
    stub({ symbol: '000963.SZ', name: '华东医药', market: 'CN' }),
  ]);
  assert.deepEqual(symbols(ranked).slice(0, 2), ['8110.SZ', '000963.SZ']);
  assert.equal(ranked.filter((row) => row.symbol === 'NVDA' || row.symbol === 'AAPL').length, 2);
  assert.ok(symbols(ranked).indexOf('8110.SZ') < symbols(ranked).indexOf('NVDA'));
});

test("online search for 华东 returns suggest hits first and never prepends default US names", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => ({
    ok: true,
    json: async () => ({
      QuotationCodeTable: {
        Data: [
          { Code: '8110', Name: '华东', QuoteID: '0.8110', SecurityTypeName: '深A', MktNum: '0', Classify: 'AStock' },
          { Code: '000963', Name: '华东医药', QuoteID: '0.000963', SecurityTypeName: '深A', MktNum: '0', Classify: 'AStock' },
          { Code: '002248', Name: '华东数控', QuoteID: '0.002248', SecurityTypeName: '深A', MktNum: '0', Classify: 'AStock' },
        ],
      },
    }),
  })) as unknown as typeof fetch;
  try {
    const rows = await searchStocksOnline('华东');
    assert.ok(rows.length >= 2);
    assert.equal(rows[0]?.name, '华东');
    assert.ok(rows.some((row) => row.symbol === '000963.SZ' && row.name === '华东医药'));
    assert.equal(rows.some((row) => row.symbol === 'NVDA' || row.symbol === 'AAPL'), false);
    assert.equal(rows.every((row) => row.name.includes('华东')), true);
  } finally {
    globalThis.fetch = original;
  }
});
