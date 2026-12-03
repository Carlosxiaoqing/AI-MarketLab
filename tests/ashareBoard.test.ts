import test from "node:test";
import assert from "node:assert/strict";
import {
  applyBoardFilter,
  boardOverrideMessage,
  classifyAShareBoard,
  filterLabel,
  isExactAShareCode,
  parseAShareSymbol,
  stockMatchesBoardFilter,
} from "../src/utils/ashareBoard";
import type { StockSymbol } from "../src/types/stock";

function stub(partial: Partial<StockSymbol> & Pick<StockSymbol, 'symbol' | 'name' | 'market'>): StockSymbol {
  return {
    pinyin: '', category: '', price: 0, change: 0, changePercent: 0, high: 0, low: 0,
    open: 0, prevClose: 0, volume: 0, amount: 0, turnoverRate: 0, peTTM: 0, pb: 0, marketCap: 0,
    ...partial,
  };
}

const fixtures = {
  sse: stub({ symbol: '600519.SH', name: '贵州茅台', market: 'CN' }),
  sse2: stub({ symbol: '601318.SH', name: '中国平安', market: 'CN' }),
  star: stub({ symbol: '688256.SH', name: '寒武纪', market: 'CN' }),
  star689: stub({ symbol: '689009.SH', name: '九号公司', market: 'CN' }),
  szse000: stub({ symbol: '000001.SZ', name: '平安银行', market: 'CN' }),
  szse001: stub({ symbol: '001979.SZ', name: '招商蛇口', market: 'CN' }),
  szse002: stub({ symbol: '002172.SZ', name: '澳洋健康', market: 'CN' }),
  szse003: stub({ symbol: '003816.SZ', name: '中国广核', market: 'CN' }),
  chinext: stub({ symbol: '300059.SZ', name: '东方财富', market: 'CN' }),
  chinext301: stub({ symbol: '301004.SZ', name: '测试创业板', market: 'CN' }),
  bse: stub({ symbol: '830799.BJ', name: '北交所测试', market: 'CN' }),
  hk: stub({ symbol: '00700.HK', name: '腾讯控股', market: 'HK' }),
  us: stub({ symbol: 'AAPL', name: '苹果', market: 'US' }),
};

test("classifyAShareBoard follows code + exchange rules, not category labels", () => {
  assert.equal(classifyAShareBoard('600519.SH'), 'sse');
  assert.equal(classifyAShareBoard('600519'), 'sse');
  assert.equal(classifyAShareBoard('sh600519'), 'sse');
  assert.equal(classifyAShareBoard('SH.600519'), 'sse');
  assert.equal(classifyAShareBoard('601318.SH'), 'sse');
  assert.equal(classifyAShareBoard('688256.SH'), 'star');
  assert.equal(classifyAShareBoard('688256'), 'star');
  assert.equal(classifyAShareBoard('689009.SH'), 'star');
  assert.equal(classifyAShareBoard('000001.SZ'), 'szse');
  assert.equal(classifyAShareBoard('001979.SZ'), 'szse');
  assert.equal(classifyAShareBoard('002172.SZ'), 'szse');
  assert.equal(classifyAShareBoard('003816.SZ'), 'szse');
  assert.equal(classifyAShareBoard('300059.SZ'), 'chinext');
  assert.equal(classifyAShareBoard('301004.SZ'), 'chinext');
  assert.equal(classifyAShareBoard('830799.BJ'), 'bse');
  assert.equal(classifyAShareBoard('920001.BJ'), 'bse');
  assert.equal(classifyAShareBoard('430047.BJ'), 'bse');
  assert.equal(classifyAShareBoard('00700.HK'), null);
  assert.equal(classifyAShareBoard('AAPL'), null);
  assert.equal(classifyAShareBoard('900901.SH'), null);
  assert.equal(classifyAShareBoard('200001.SZ'), null);
  assert.equal(classifyAShareBoard('600519.SH', 'HK'), null);
  assert.equal(classifyAShareBoard('600519.SH', 'US'), null);
});

test("parseAShareSymbol accepts common code formats and rejects incomplete input", () => {
  assert.deepEqual(parseAShareSymbol('600519'), { code: '600519', exchange: 'SH', symbol: '600519.SH' });
  assert.deepEqual(parseAShareSymbol('002172.SZ'), { code: '002172', exchange: 'SZ', symbol: '002172.SZ' });
  assert.equal(parseAShareSymbol('60051'), null);
  assert.equal(parseAShareSymbol('贵州茅台'), null);
  assert.equal(isExactAShareCode('600519'), true);
  assert.equal(isExactAShareCode('600519.SH'), true);
  assert.equal(isExactAShareCode('茅台'), false);
});

test("default all filter keeps every market, including 北交所, and official labels stay as specified", () => {
  const rows = Object.values(fixtures);
  const result = applyBoardFilter(rows, 'all');
  assert.equal(result.rows.length, rows.length);
  assert.equal(result.exactOutsideFilter, false);
  assert.equal(filterLabel('all'), '全部');
  assert.equal(filterLabel('szse'), '深主板');
  assert.equal(filterLabel('sse'), '上证');
});

test("board filters narrow suggestions, and 北交所 is outside the four official classes", () => {
  const rows = Object.values(fixtures);
  assert.deepEqual(
    applyBoardFilter(rows, 'sse').rows.map((row) => row.symbol),
    ['600519.SH', '601318.SH'],
  );
  assert.deepEqual(
    applyBoardFilter(rows, 'star').rows.map((row) => row.symbol),
    ['688256.SH', '689009.SH'],
  );
  assert.deepEqual(
    applyBoardFilter(rows, 'szse').rows.map((row) => row.symbol),
    ['000001.SZ', '001979.SZ', '002172.SZ', '003816.SZ'],
  );
  assert.deepEqual(
    applyBoardFilter(rows, 'chinext').rows.map((row) => row.symbol),
    ['300059.SZ', '301004.SZ'],
  );
  assert.deepEqual(
    applyBoardFilter(rows, 'bse').rows.map((row) => row.symbol),
    ['830799.BJ'],
  );
  assert.equal(stockMatchesBoardFilter(fixtures.hk, 'sse'), false);
  assert.equal(stockMatchesBoardFilter(fixtures.us, 'all'), true);
});

test("a complete code is not rejected by the current board filter and explains the actual board", () => {
  const rows = Object.values(fixtures);
  const result = applyBoardFilter(rows, 'chinext', '600519');
  assert.equal(result.exactOutsideFilter, true);
  assert.equal(result.exactOverride?.symbol, '600519.SH');
  assert.equal(result.rows[0]?.symbol, '600519.SH');
  assert.ok(result.rows.some((row) => row.symbol === '300059.SZ'));
  assert.equal(
    boardOverrideMessage(fixtures.sse, 'chinext'),
    '600519.SH 属于上证，已按代码打开；当前筛选是创业板。',
  );
  assert.equal(boardOverrideMessage(fixtures.sse, 'all'), null);
  const inside = applyBoardFilter(rows, 'sse', '600519.SH');
  assert.equal(inside.exactOutsideFilter, false);
  assert.equal(inside.exactOverride, null);
});

test("example category labels are not used for board classification", () => {
  const tagged = stub({
    symbol: '600519.SH',
    name: '贵州茅台',
    market: 'CN',
    category: '白酒消费',
  });
  assert.equal(classifyAShareBoard(tagged.symbol, tagged.market), 'sse');
  assert.equal(tagged.category, '白酒消费');
});
