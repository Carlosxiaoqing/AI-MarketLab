import type { StockSymbol } from '../types/stock';
import { classifyStockBoard, type AShareBoardId } from './ashareBoard';

export const REVIEW_BASKET_KEY = 'marketlab_review_basket';
export const RECENT_VIEWS_KEY = 'marketlab_recent_views';
export const RECENT_VIEWS_LIMIT = 10;
export const REVIEW_BASKET_LIMIT = 20;

export interface ReviewItem {
  symbol: string;
  name: string;
  market: StockSymbol['market'];
  board: AShareBoardId | null;
  updatedAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

export function getDefaultStorage(): StorageLike {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Private mode or blocked storage.
  }
  return memoryStorage();
}

function readList(storage: StorageLike, key: string): ReviewItem[] {
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: ReviewItem[] = [];
    const seen = new Set<string>();
    for (const row of parsed) {
      if (!row || typeof row.symbol !== 'string' || !row.symbol.trim()) continue;
      const symbol = String(row.symbol).trim().toUpperCase();
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      const market = row.market === 'HK' || row.market === 'US' || row.market === 'CN' ? row.market : 'CN';
      items.push({
        symbol,
        name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : symbol,
        market,
        board: row.board === 'sse' || row.board === 'star' || row.board === 'szse' || row.board === 'chinext' || row.board === 'bse'
          ? row.board
          : null,
        updatedAt: typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? row.updatedAt : 0,
      });
    }
    return items;
  } catch {
    return [];
  }
}

function writeList(storage: StorageLike, key: string, items: ReviewItem[]): void {
  try {
    storage.setItem(key, JSON.stringify(items));
  } catch {
    // Quota or blocked storage — keep the in-memory state only.
  }
}

export function itemFromStock(stock: Pick<StockSymbol, 'symbol' | 'name' | 'market'>, at = Date.now()): ReviewItem {
  return {
    symbol: stock.symbol.trim().toUpperCase(),
    name: stock.name || stock.symbol,
    market: stock.market,
    board: classifyStockBoard(stock),
    updatedAt: at,
  };
}

export function loadReviewBasket(storage: StorageLike = getDefaultStorage()): ReviewItem[] {
  return readList(storage, REVIEW_BASKET_KEY);
}

export function loadRecentViews(storage: StorageLike = getDefaultStorage()): ReviewItem[] {
  return readList(storage, RECENT_VIEWS_KEY).slice(0, RECENT_VIEWS_LIMIT);
}

export function isInReviewBasket(items: ReviewItem[], symbol: string): boolean {
  const key = symbol.trim().toUpperCase();
  return items.some((item) => item.symbol === key);
}

export function addToReviewBasket(
  items: ReviewItem[],
  stock: Pick<StockSymbol, 'symbol' | 'name' | 'market'>,
  storage: StorageLike = getDefaultStorage(),
  at = Date.now(),
): ReviewItem[] {
  const nextItem = itemFromStock(stock, at);
  const rest = items.filter((item) => item.symbol !== nextItem.symbol);
  const next = [nextItem, ...rest].slice(0, REVIEW_BASKET_LIMIT);
  writeList(storage, REVIEW_BASKET_KEY, next);
  return next;
}

export function removeFromReviewBasket(
  items: ReviewItem[],
  symbol: string,
  storage: StorageLike = getDefaultStorage(),
): ReviewItem[] {
  const key = symbol.trim().toUpperCase();
  const next = items.filter((item) => item.symbol !== key);
  writeList(storage, REVIEW_BASKET_KEY, next);
  return next;
}

/**
 * Record a viewed symbol in recent history. This never adds the symbol to the review basket.
 */
export function recordRecentView(
  items: ReviewItem[],
  stock: Pick<StockSymbol, 'symbol' | 'name' | 'market'>,
  storage: StorageLike = getDefaultStorage(),
  at = Date.now(),
): ReviewItem[] {
  const nextItem = itemFromStock(stock, at);
  const rest = items.filter((item) => item.symbol !== nextItem.symbol);
  const next = [nextItem, ...rest].slice(0, RECENT_VIEWS_LIMIT);
  writeList(storage, RECENT_VIEWS_KEY, next);
  return next;
}
