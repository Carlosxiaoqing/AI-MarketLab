import test from "node:test";
import assert from "node:assert/strict";
import {
  REVIEW_BASKET_KEY,
  RECENT_VIEWS_KEY,
  RECENT_VIEWS_LIMIT,
  REVIEW_BASKET_LIMIT,
  addToReviewBasket,
  isInReviewBasket,
  itemFromStock,
  loadRecentViews,
  loadReviewBasket,
  recordRecentView,
  removeFromReviewBasket,
  type StorageLike,
} from "../src/utils/reviewSession";
import type { StockSymbol } from "../src/types/stock";

function stub(partial: Partial<StockSymbol> & Pick<StockSymbol, 'symbol' | 'name' | 'market'>): StockSymbol {
  return {
    pinyin: '', category: '', price: 0, change: 0, changePercent: 0, high: 0, low: 0,
    open: 0, prevClose: 0, volume: 0, amount: 0, turnoverRate: 0, peTTM: 0, pb: 0, marketCap: 0,
    ...partial,
  };
}

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

const moutai = stub({ symbol: '600519.SH', name: '贵州茅台', market: 'CN' });
const cambricon = stub({ symbol: '688256.SH', name: '寒武纪', market: 'CN' });
const east = stub({ symbol: '300059.SZ', name: '东方财富', market: 'CN' });

test("review basket persists locally, can be removed, and never uses the 自选 name in storage keys", () => {
  const storage = memory();
  let basket = loadReviewBasket(storage);
  assert.deepEqual(basket, []);
  basket = addToReviewBasket(basket, moutai, storage, 1000);
  basket = addToReviewBasket(basket, cambricon, storage, 2000);
  assert.equal(basket.length, 2);
  assert.equal(basket[0]?.symbol, '688256.SH');
  assert.equal(basket[0]?.board, 'star');
  assert.equal(isInReviewBasket(basket, '600519.sh'), true);
  const saved = JSON.parse(storage.getItem(REVIEW_BASKET_KEY) || '[]');
  assert.equal(Array.isArray(saved), true);
  assert.equal(REVIEW_BASKET_KEY.includes('自选'), false);
  assert.equal(RECENT_VIEWS_KEY.includes('自选'), false);
  basket = removeFromReviewBasket(basket, '600519.SH', storage);
  assert.equal(basket.length, 1);
  assert.equal(isInReviewBasket(basket, '600519.SH'), false);
  assert.equal(loadReviewBasket(storage).length, 1);
});

test("adding an existing basket item updates it in place and does not duplicate", () => {
  const storage = memory();
  let basket = addToReviewBasket([], moutai, storage, 1000);
  basket = addToReviewBasket(basket, { ...moutai, name: '茅台' }, storage, 2000);
  assert.equal(basket.length, 1);
  assert.equal(basket[0]?.name, '茅台');
  assert.equal(basket[0]?.updatedAt, 2000);
});

test("review basket drops the oldest item when the cap is exceeded", () => {
  const storage = memory();
  let basket = loadReviewBasket(storage);
  for (let i = 0; i < REVIEW_BASKET_LIMIT + 3; i++) {
    const code = String(600000 + i);
    basket = addToReviewBasket(
      basket,
      stub({ symbol: `${code}.SH`, name: code, market: 'CN' }),
      storage,
      i + 1,
    );
  }
  assert.equal(basket.length, REVIEW_BASKET_LIMIT);
  assert.equal(basket[0]?.symbol, `${600000 + REVIEW_BASKET_LIMIT + 2}.SH`);
  assert.equal(basket.some((item) => item.symbol === '600000.SH'), false);
});

test("recent views stay separate from the basket, cap at 10, and are not auto-added to the basket", () => {
  const storage = memory();
  let recent = recordRecentView([], moutai, storage, 1);
  recent = recordRecentView(recent, cambricon, storage, 2);
  assert.equal(loadReviewBasket(storage).length, 0);
  assert.equal(recent.length, 2);
  assert.equal(recent[0]?.symbol, '688256.SH');

  for (let i = 0; i < 12; i++) {
    recent = recordRecentView(
      recent,
      stub({ symbol: `3000${String(i).padStart(2, '0')}.SZ`, name: `股${i}`, market: 'CN' }),
      storage,
      10 + i,
    );
  }
  recent = loadRecentViews(storage);
  assert.equal(recent.length, RECENT_VIEWS_LIMIT);
  assert.equal(recent[0]?.symbol, '300011.SZ');
  assert.equal(recent.some((item) => item.symbol === '600519.SH' || item.symbol === '688256.SH'), false);
  assert.equal(loadReviewBasket(storage).length, 0);
});

test("corrupt local storage is treated as empty, and itemFromStock classifies the board", () => {
  const storage = memory();
  storage.setItem(REVIEW_BASKET_KEY, '{not-json');
  storage.setItem(RECENT_VIEWS_KEY, '{"oops":true}');
  assert.deepEqual(loadReviewBasket(storage), []);
  assert.deepEqual(loadRecentViews(storage), []);
  const item = itemFromStock(east, 5);
  assert.equal(item.board, 'chinext');
  assert.equal(item.symbol, '300059.SZ');
});
