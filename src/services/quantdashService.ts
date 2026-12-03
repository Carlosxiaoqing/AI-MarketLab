import { KLINE_PERIODS, parseTencentKlineBars, parseEastmoneyBars, normalizeBars, parseTencentMinutePoints, rollupMonthlyBars } from '../utils/marketData';
import { getTencentSymbol, getEastmoneyId, parseTencentSnapshot } from '../utils/quoteSnapshot';
import { StockSymbol, KlineInterval, KlineBar, MarketType, IntradayMinutePoint, OrderBook } from '../types/stock';
import { POPULAR_STOCKS } from '../data/mockStocks';
import { enrichAllIndicators } from '../utils/indicators';

export interface KlineResponseData {
  bars: KlineBar[];
  minutePoints?: IntradayMinutePoint[];
  prevClose?: number;
  tradeDate?: string;
}

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
  latencyMs: number;
  source: string;
}

// Extended baseline list with accurate quoteIds, categories, and pinyin
export const BASE_STOCKS: StockSymbol[] = [
  ...POPULAR_STOCKS.map((s) => ({
    ...s,
    quoteId: s.symbol.endsWith('.SH')
      ? `1.${s.symbol.replace('.SH', '')}`
      : s.symbol.endsWith('.SZ')
      ? `0.${s.symbol.replace('.SZ', '')}`
      : undefined,
  })),
  {
    symbol: '002172.SZ',
    name: '澳洋健康',
    market: 'CN',
    pinyin: 'AYJK',
    category: '深A医药健康',
    price: 5.77,
    change: -0.02,
    changePercent: -0.35,
    high: 5.95,
    low: 5.50,
    open: 5.83,
    prevClose: 5.79,
    volume: 1410754,
    amount: 808855018,
    turnoverRate: 18.44,
    peTTM: 130.3,
    pb: 6.37,
    marketCap: 44.15,
    quoteId: '0.002172',
  },
  {
    symbol: '601318.SH',
    name: '中国平安',
    market: 'CN',
    pinyin: 'ZGPA',
    category: '沪A金融保险',
    price: 49.80,
    change: 0.65,
    changePercent: 1.32,
    high: 50.20,
    low: 49.10,
    open: 49.30,
    prevClose: 49.15,
    volume: 580000,
    amount: 2880000000,
    turnoverRate: 0.54,
    peTTM: 8.5,
    pb: 0.95,
    marketCap: 9100,
    quoteId: '1.601318',
  },
  {
    symbol: '002475.SZ',
    name: '立讯精密',
    market: 'CN',
    pinyin: 'LXJM',
    category: '深A电子科技',
    price: 41.25,
    change: 1.15,
    changePercent: 2.87,
    high: 41.80,
    low: 40.10,
    open: 40.20,
    prevClose: 40.10,
    volume: 850000,
    amount: 3480000000,
    turnoverRate: 1.25,
    peTTM: 24.8,
    pb: 4.8,
    marketCap: 2980,
    quoteId: '0.002475',
  },
  {
    symbol: '300059.SZ',
    name: '东方财富',
    market: 'CN',
    pinyin: 'DFCF',
    category: '创业板金融科技',
    price: 21.80,
    change: 0.72,
    changePercent: 3.42,
    high: 22.30,
    low: 21.05,
    open: 21.10,
    prevClose: 21.08,
    volume: 5200000,
    amount: 11300000000,
    turnoverRate: 4.15,
    peTTM: 36.2,
    pb: 4.5,
    marketCap: 3450,
    quoteId: '0.300059',
  },
  {
    symbol: '601127.SH',
    name: '赛力斯',
    market: 'CN',
    pinyin: 'SLS',
    category: '沪A智能汽车',
    price: 112.50,
    change: 3.40,
    changePercent: 3.12,
    high: 114.80,
    low: 108.50,
    open: 109.00,
    prevClose: 109.10,
    volume: 680000,
    amount: 7600000000,
    turnoverRate: 4.52,
    peTTM: 35.8,
    pb: 7.2,
    marketCap: 1690,
    quoteId: '1.601127',
  },
  {
    symbol: '688256.SH',
    name: '寒武纪',
    market: 'CN',
    pinyin: 'HWJ',
    category: '科创板AI芯片',
    price: 498.00,
    change: 18.50,
    changePercent: 3.86,
    high: 512.00,
    low: 480.00,
    open: 482.00,
    prevClose: 479.50,
    volume: 98000,
    amount: 4880000000,
    turnoverRate: 2.35,
    peTTM: 145.0,
    pb: 18.5,
    marketCap: 2080,
    quoteId: '1.688256',
  },
  {
    symbol: '600900.SH',
    name: '长江电力',
    market: 'CN',
    pinyin: 'CJDL',
    category: '沪A高股息电力',
    price: 29.80,
    change: 0.18,
    changePercent: 0.61,
    high: 30.05,
    low: 29.62,
    open: 29.70,
    prevClose: 29.62,
    volume: 450000,
    amount: 1340000000,
    turnoverRate: 0.22,
    peTTM: 21.0,
    pb: 3.1,
    marketCap: 7290,
    quoteId: '1.600900',
  },
  {
    symbol: '601857.SH',
    name: '中国石油',
    market: 'CN',
    pinyin: 'ZGSY',
    category: '沪A核心央企',
    price: 8.85,
    change: 0.09,
    changePercent: 1.03,
    high: 8.92,
    low: 8.78,
    open: 8.80,
    prevClose: 8.76,
    volume: 1200000,
    amount: 1060000000,
    turnoverRate: 0.15,
    peTTM: 9.8,
    pb: 0.92,
    marketCap: 16200,
    quoteId: '1.601857',
  },
  {
    symbol: '000858.SZ',
    name: '五粮液',
    market: 'CN',
    pinyin: 'WLY',
    category: '深A白酒龙头',
    price: 138.50,
    change: 2.10,
    changePercent: 1.54,
    high: 139.80,
    low: 136.20,
    open: 136.80,
    prevClose: 136.40,
    volume: 185000,
    amount: 2560000000,
    turnoverRate: 0.48,
    peTTM: 18.2,
    pb: 4.1,
    marketCap: 5370,
    quoteId: '0.000858',
  },
  {
    symbol: '000333.SZ',
    name: '美的集团',
    market: 'CN',
    pinyin: 'MDJT',
    category: '深A白色家电',
    price: 74.30,
    change: 1.25,
    changePercent: 1.71,
    high: 74.90,
    low: 73.10,
    open: 73.50,
    prevClose: 73.05,
    volume: 245000,
    amount: 1810000000,
    turnoverRate: 0.38,
    peTTM: 14.5,
    pb: 2.8,
    marketCap: 5200,
    quoteId: '0.000333',
  },
  {
    symbol: '002230.SZ',
    name: '科大讯飞',
    market: 'CN',
    pinyin: 'KDXF',
    category: '深A人工智能',
    price: 48.60,
    change: 1.85,
    changePercent: 3.96,
    high: 49.30,
    low: 46.80,
    open: 47.10,
    prevClose: 46.75,
    volume: 680000,
    amount: 3280000000,
    turnoverRate: 3.12,
    peTTM: 85.0,
    pb: 6.2,
    marketCap: 1120,
    quoteId: '0.002230',
  },
  {
    symbol: '300033.SZ',
    name: '同花顺',
    market: 'CN',
    pinyin: 'THS',
    category: '创业板金融信息',
    price: 288.00,
    change: 12.50,
    changePercent: 4.54,
    high: 295.00,
    low: 278.00,
    open: 280.00,
    prevClose: 275.50,
    volume: 120000,
    amount: 3450000000,
    turnoverRate: 4.25,
    peTTM: 78.0,
    pb: 18.5,
    marketCap: 1540,
    quoteId: '0.300033',
  },
  {
    symbol: '601138.SH',
    name: '工业富联',
    market: 'CN',
    pinyin: 'GYFL',
    category: '沪AAI服务器',
    price: 24.50,
    change: 0.95,
    changePercent: 4.03,
    high: 25.10,
    low: 23.60,
    open: 23.80,
    prevClose: 23.55,
    volume: 1450000,
    amount: 3550000000,
    turnoverRate: 1.55,
    peTTM: 22.0,
    pb: 3.5,
    marketCap: 4860,
    quoteId: '1.601138',
  },
  {
    symbol: '688041.SH',
    name: '海光信息',
    market: 'CN',
    pinyin: 'HGXX',
    category: '科创板国产CPU',
    price: 135.20,
    change: 5.60,
    changePercent: 4.32,
    high: 138.00,
    low: 130.50,
    open: 131.00,
    prevClose: 129.60,
    volume: 210000,
    amount: 2820000000,
    turnoverRate: 2.45,
    peTTM: 115.0,
    pb: 12.0,
    marketCap: 3140,
    quoteId: '1.688041',
  },
  {
    symbol: '600276.SH',
    name: '恒瑞医药',
    market: 'CN',
    pinyin: 'HRYY',
    category: '沪A创新药龙头',
    price: 48.90,
    change: 0.85,
    changePercent: 1.77,
    high: 49.40,
    low: 48.05,
    open: 48.20,
    prevClose: 48.05,
    volume: 380000,
    amount: 1850000000,
    turnoverRate: 0.60,
    peTTM: 42.0,
    pb: 6.8,
    marketCap: 3110,
    quoteId: '1.600276',
  },
  {
    symbol: '601899.SH',
    name: '紫金矿业',
    market: 'CN',
    pinyin: 'ZJKY',
    category: '沪A黄金资源',
    price: 17.80,
    change: 0.42,
    changePercent: 2.42,
    high: 18.10,
    low: 17.45,
    open: 17.50,
    prevClose: 17.38,
    volume: 980000,
    amount: 1740000000,
    turnoverRate: 0.48,
    peTTM: 16.5,
    pb: 3.2,
    marketCap: 4680,
    quoteId: '1.601899',
  },
  {
    symbol: '09988.HK',
    name: '阿里巴巴',
    market: 'HK',
    pinyin: 'BABA',
    category: '港股电商科技',
    price: 88.50,
    change: 2.10,
    changePercent: 2.43,
    high: 89.60,
    low: 86.80,
    open: 87.20,
    prevClose: 86.40,
    volume: 2450000,
    amount: 2160000000,
    turnoverRate: 0.15,
    peTTM: 16.2,
    pb: 1.4,
    marketCap: 17200,
    quoteId: '116.09988',
  },
  {
    symbol: '03690.HK',
    name: '美团',
    market: 'HK',
    pinyin: 'MT',
    category: '港股本地生活',
    price: 156.40,
    change: 4.80,
    changePercent: 3.17,
    high: 158.50,
    low: 152.00,
    open: 153.00,
    prevClose: 151.60,
    volume: 1890000,
    amount: 2940000000,
    turnoverRate: 0.35,
    peTTM: 28.5,
    pb: 5.2,
    marketCap: 9680,
    quoteId: '116.03690',
  },
  {
    symbol: '01810.HK',
    name: '小米集团',
    market: 'HK',
    pinyin: 'XM',
    category: '港股智能消费',
    price: 28.60,
    change: 0.95,
    changePercent: 3.44,
    high: 29.10,
    low: 27.80,
    open: 28.00,
    prevClose: 27.65,
    volume: 4500000,
    amount: 1280000000,
    turnoverRate: 0.22,
    peTTM: 26.0,
    pb: 3.8,
    marketCap: 7150,
    quoteId: '116.01810',
  },
  {
    symbol: 'NVDA',
    name: '英伟达 (NVIDIA)',
    market: 'US',
    pinyin: 'NVDA',
    category: '美股AI算力龙头',
    price: 214.13,
    change: -3.11,
    changePercent: -1.43,
    high: 218.68,
    low: 213.32,
    open: 216.56,
    prevClose: 217.24,
    volume: 52000000,
    amount: 26145000000,
    turnoverRate: 0.50,
    peTTM: 27.1,
    pb: 38.0,
    marketCap: 52400,
    quoteId: '105.NVDA',
  },
  {
    symbol: 'TSLA',
    name: '特斯拉 (Tesla)',
    market: 'US',
    pinyin: 'TSLA',
    category: '美股智能电动车',
    price: 265.40,
    change: 5.80,
    changePercent: 2.23,
    high: 268.90,
    low: 260.10,
    open: 261.00,
    prevClose: 259.60,
    volume: 65000000,
    amount: 17200000000,
    turnoverRate: 2.1,
    peTTM: 68.5,
    pb: 12.4,
    marketCap: 8450,
    quoteId: '105.TSLA',
  },
  {
    symbol: 'AAPL',
    name: '苹果 (Apple)',
    market: 'US',
    pinyin: 'AAPL',
    category: '美股全球科技旗舰',
    price: 232.50,
    change: 2.10,
    changePercent: 0.91,
    high: 234.20,
    low: 230.80,
    open: 231.00,
    prevClose: 230.40,
    volume: 48000000,
    amount: 11100000000,
    turnoverRate: 0.8,
    peTTM: 34.0,
    pb: 45.0,
    marketCap: 35200,
    quoteId: '105.AAPL',
  }
];

export function uniqueStocksBySymbol(stocks: StockSymbol[]): StockSymbol[] {
  const seen = new Set<string>();
  const unique: StockSymbol[] = [];
  for (const stock of stocks) {
    const key = stock.symbol.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(stock);
  }
  return unique;
}

/** Rank rows so the typed query (exact name, prefix, code, then contains) beats catalog order. */
export function rankSearchResults(query: string, stocks: StockSymbol[]): StockSymbol[] {
  const trimmed = query.trim();
  if (!trimmed) return uniqueStocksBySymbol(stocks);
  const upper = trimmed.toUpperCase();
  const score = (stock: StockSymbol): number => {
    const symbol = stock.symbol.toUpperCase();
    const bare = symbol.replace(/\.(SH|SZ|HK|BJ)$/i, '');
    const name = stock.name;
    const pinyin = (stock.pinyin || '').toUpperCase();
    if (name === trimmed || symbol === upper || bare === upper || pinyin === upper) return 0;
    if (name.startsWith(trimmed) || symbol.startsWith(upper) || bare.startsWith(upper)) return 1;
    if (name.includes(trimmed) || pinyin.includes(upper) || symbol.includes(upper) || bare.includes(upper)) return 2;
    return 3;
  };
  return uniqueStocksBySymbol(stocks)
    .map((stock, index) => ({ stock, index, score: score(stock) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((row) => row.stock);
}

export const ALL_SUPPORTED_STOCKS = uniqueStocksBySymbol(BASE_STOCKS);

/**
 * Format standard code for Tencent Finance (e.g. sz002172, sh600519, hk00700, usAAPL)
 */
export function getTencentCode(stock: StockSymbol): string {
  return getTencentSymbol(stock);
}

/**
 * Determine secid used by the Eastmoney financial API
 */
export function getSecId(stock: StockSymbol): string {
  return getEastmoneyId(stock);
}

// In-memory LRU search cache for 0ms repetitive query response
const searchCache = new Map<string, StockSymbol[]>();
const SUGGEST_COUNT = 15;
const SUGGEST_TIMEOUT_MS = 8000;

function combinedAbortSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  const any = (AbortSignal as typeof AbortSignal & { any?: (signals: AbortSignal[]) => AbortSignal }).any;
  return signal && typeof any === 'function' ? any([signal, timeout]) : (signal || timeout);
}

function looksLikeSecurityCode(query: string): boolean {
  const trimmed = query.trim();
  return /^(?:(?:SH|SZ|BJ)[.:]?)?\d{6}(?:\.(?:SH|SZ|BJ))?$/i.test(trimmed)
    || /^\d{5}(?:\.HK)?$/i.test(trimmed)
    || /^[A-Z]{1,5}$/.test(trimmed.toUpperCase());
}

/** Map an Eastmoney suggest row onto MarketLab's StockSymbol shape. */
export function mapEastmoneySuggestItem(item: {
  Code?: string;
  Name?: string;
  QuoteID?: string;
  PinYin?: string;
  SecurityTypeName?: string;
  SecurityType?: string;
  Classify?: string;
  MktNum?: string | number;
}): StockSymbol | null {
  const code = String(item.Code || '').trim();
  const name = String(item.Name || '').trim();
  if (!code || !name) return null;
  const quoteId = String(item.QuoteID || '');
  const secType = String(item.SecurityTypeName || '');
  const classify = String(item.Classify || '').toLowerCase();
  const mktNum = String(item.MktNum ?? '');
  const isHK = secType.includes('港') || classify.includes('hk') || mktNum === '116';
  const isUS = secType.includes('美') || classify.includes('us') || mktNum === '105' || String(item.SecurityType) === '7';
  const isAShareHint = /沪A|深A|创业板|科创|京A|北交|A股/.test(secType) || classify === 'astock';
  if (!isHK && !isUS && secType && /债券|基金|ETF|三板|指数/.test(secType) && !isAShareHint) return null;
  const isBJ = !isHK && !isUS && (
    secType.includes('北') || secType.includes('京A') || mktNum === '90'
    || quoteId.startsWith('8.') || /^[489]\d{5}$/.test(code)
  );
  const market: MarketType = isUS ? 'US' : isHK ? 'HK' : 'CN';
  const fullSymbol = isUS
    ? code
    : isHK
    ? (code.endsWith('.HK') ? code : `${code}.HK`)
    : isBJ
    ? `${code}.BJ`
    : quoteId.startsWith('1.') || mktNum === '1' || code.startsWith('6')
    ? `${code}.SH`
    : `${code}.SZ`;
  const existing = ALL_SUPPORTED_STOCKS.find(
    (s) => s.symbol.toUpperCase() === fullSymbol.toUpperCase() || s.symbol.toUpperCase() === code.toUpperCase()
  );
  if (existing) return existing;
  return {
    symbol: fullSymbol,
    name,
    market,
    pinyin: item.PinYin || code,
    category: secType || 'A股',
    price: 15.0,
    change: 0.0,
    changePercent: 0.0,
    high: 15.0,
    low: 15.0,
    open: 15.0,
    prevClose: 15.0,
    volume: 100000,
    amount: 1500000,
    turnoverRate: 1.0,
    peTTM: 20.0,
    pb: 2.0,
    marketCap: 100,
    quoteId,
  };
}

export function parseEastmoneySuggest(json: unknown): StockSymbol[] {
  const items = (json as { QuotationCodeTable?: { Data?: unknown } } | null)?.QuotationCodeTable?.Data;
  if (!Array.isArray(items)) return [];
  const rows: StockSymbol[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const row = mapEastmoneySuggestItem(item as Parameters<typeof mapEastmoneySuggestItem>[0]);
    if (!row || seen.has(row.symbol)) continue;
    seen.add(row.symbol);
    rows.push(row);
  }
  return rows;
}

/**
 * 0ms Synchronous local fuzzy match for instant keystroke feedback
 */
export function searchStocksInstant(query: string): StockSymbol[] {
  const trimmed = query.trim();
  if (!trimmed) return ALL_SUPPORTED_STOCKS;

  const lower = trimmed.toLowerCase();
  const upper = trimmed.toUpperCase();

  return rankSearchResults(trimmed, ALL_SUPPORTED_STOCKS.filter((s) => {
    return (
      s.symbol.toLowerCase().includes(lower) ||
      s.symbol.replace(/\.(SH|SZ|HK|BJ)/i, '').includes(upper) ||
      s.name.includes(trimmed) ||
      s.pinyin.toUpperCase().includes(upper) ||
      s.category.includes(trimmed)
    );
  }));
}

/**
 * Real-time online fuzzy search querying official stock database with caching & deduplication
 */
export async function searchStocksOnline(query: string, signal?: AbortSignal): Promise<StockSymbol[]> {
  const trimmed = query.trim();
  if (!trimmed) return ALL_SUPPORTED_STOCKS;

  const cacheKey = trimmed.toLowerCase();
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  // Instant local candidates
  const localMatches = searchStocksInstant(trimmed);

  try {
    const url = `/api/suggest/api/suggest/get?input=${encodeURIComponent(trimmed)}&type=14&count=${SUGGEST_COUNT}`;
    const res = await fetch(url, { signal: combinedAbortSignal(signal, SUGGEST_TIMEOUT_MS) });
    if (res.ok) {
      const remoteResults = parseEastmoneySuggest(await res.json());
      if (remoteResults.length > 0) {
        // Typed suggest hits first; only append local catalog rows that already matched the query.
        const symbolMap = new Map<string, StockSymbol>();
        remoteResults.forEach((s) => symbolMap.set(s.symbol, s));
        localMatches.forEach((s) => {
          if (!symbolMap.has(s.symbol)) symbolMap.set(s.symbol, s);
        });
        const merged = rankSearchResults(trimmed, Array.from(symbolMap.values()));
        searchCache.set(cacheKey, merged);
        return merged;
      }
    }
  } catch (err) {
    // If remote fails or times out, keep local matches and retry next time (do not cache a miss).
  }

  if (localMatches.length > 0) return localMatches;
  // Only synthesize a row for code-like input. Chinese names must come from suggest or the local catalog;
  // caching a dummy "标的 华创" would hide later successful typeahead.
  if (looksLikeSecurityCode(trimmed)) return [resolveStockSymbol(trimmed)];
  return [];
}

/**
 * Resolve any user search input (Code, Name, Pinyin) into a valid StockSymbol
 */
export function resolveStockSymbol(input: string): StockSymbol {
  const trimmed = input.trim();
  const upper = trimmed.toUpperCase();

  const found = BASE_STOCKS.find(
    (s) =>
      s.symbol.toUpperCase() === upper ||
      s.symbol.replace(/\.(SH|SZ|HK)/g, '') === upper ||
      s.name === trimmed ||
      s.pinyin.toUpperCase() === upper
  );
  if (found) return found;

  const isUS = /^[A-Z]{1,5}$/.test(upper);
  const isHK = /^\d{5}(\.HK)?$/.test(upper);
  const isSH = /\.(SH|SS)$/.test(upper) || (!/\.(SZ|BJ)$/.test(upper) && upper.startsWith('6'));
  const isBJ = upper.endsWith('.BJ') || /^[489]/.test(upper);

  let fullSymbol = upper;
  let quoteId = '';
  if (!isUS) {
    if (isHK) {
      fullSymbol = upper.endsWith('.HK') ? upper : `${upper}.HK`;
      quoteId = `116.${upper.replace('.HK', '')}`;
    } else {
      const raw = upper.replace(/\.(SH|SS|SZ|BJ)$/, '');
      fullSymbol = isBJ ? `${raw}.BJ` : isSH ? `${raw}.SH` : `${raw}.SZ`;
      quoteId = isSH ? `1.${raw}` : `0.${raw}`;
    }
  }

  return {
    symbol: fullSymbol,
    name: `标的 ${trimmed}`,
    market: isUS ? 'US' : isHK ? 'HK' : 'CN',
    pinyin: upper.replace(/[^A-Z]/g, ''),
    category: isUS ? '美股标的' : isHK ? '港股标的' : isSH ? '沪A标的' : '深A标的',
    price: 15.0,
    change: 0.15,
    changePercent: 1.0,
    high: 15.3,
    low: 14.8,
    open: 14.9,
    prevClose: 14.85,
    volume: 250000,
    amount: 3750000,
    turnoverRate: 1.5,
    peTTM: 25.0,
    pb: 2.5,
    marketCap: 120,
    quoteId,
  };
}

/** Fetch complete timeline data from independent gateways concurrently. */
export async function fetchIntradayMinuteData(stock: StockSymbol): Promise<{
  points: IntradayMinutePoint[]; prevClose: number; tradeDate?: string; source?: string; dataOrigin: 'market' | 'unavailable';
}> {
  type Timeline = { points: IntradayMinutePoint[]; prevClose: number; tradeDate?: string; source: string; dataOrigin: 'market' };
  const code = getTencentCode(stock);
  const result = await raceAvailable<Timeline>([
    async (signal) => {
      try {
        const response = await fetch('/api/minute/appstock/app/minute/query?code=' + code,
          { signal: requestSignal(5000, signal), cache: 'no-store' });
        if (!response.ok) return null;
        const json = await response.json(), data = json?.data?.[code];
        const fields = data?.qt?.[code], raw = data?.data?.data;
        const quote = Array.isArray(fields) ? parseTencentSnapshot(fields, stock, '腾讯分时快照') : null;
        const tradeDate = String(data?.data?.date || '').replace(/\D/g, '');
        const quoteDate = quote?.timestamp?.replace(/\D/g, '').slice(0, 8);
        if (!quote || !Array.isArray(raw) || (tradeDate && quoteDate && tradeDate !== quoteDate)) return null;
        const points = parseTencentMinutePoints(raw, quote.prevClose, stock.market);
        return points.length ? { points, prevClose: quote.prevClose, tradeDate, source: '腾讯分时行情', dataOrigin: 'market' } : null;
      } catch { return null; }
    },
    async (signal) => {
      const [history, quote] = await Promise.all([fetchKlineSources(stock, '1m', signal), fetchLatestQuote(stock, signal)]);
      const bars = history?.bars || [], tradeDate = bars.at(-1)?.date.slice(0, 10).replace(/-/g, '');
      if (!quote || !tradeDate || quote.timestamp?.replace(/\D/g, '').slice(0, 8) !== tradeDate) return null;
      let cumulativeVolume = 0, cumulativeAmount = 0;
      const points = bars.filter((bar) => bar.date.slice(0, 10).replace(/-/g, '') === tradeDate).map((bar) => {
        cumulativeVolume += bar.volume; cumulativeAmount += bar.amount;
        const change = +(bar.close - quote.prevClose).toFixed(4);
        return { time: bar.date.slice(11, 16), price: bar.close,
          avgPrice: cumulativeVolume > 0 ? cumulativeAmount / cumulativeVolume : bar.close,
          hasVwap: stock.market === 'CN' && cumulativeVolume > 0, amountAvailable: true,
          volume: bar.volume, volumeUnit: bar.volumeUnit, amount: bar.amount, change,
          changePercent: +(change / quote.prevClose * 100).toFixed(2) };
      });
      return points.length ? { points, prevClose: quote.prevClose, tradeDate,
        source: history!.source.replace('分钟 K 线', '分时').replace('K 线', '分时'), dataOrigin: 'market' } : null;
    },
  ]);
  return result || { points: [], prevClose: 0, dataOrigin: 'unavailable' };
}

export function getSinaSymbol(stock: StockSymbol): string {
  const sym = stock.symbol.toUpperCase();
  const raw = sym.replace(/\.(SH|SZ|HK|BJ|SS)/i, '').toLowerCase();
  if (stock.market === 'HK') {
    return `hk${raw.padStart(5, '0')}`;
  }
  if (stock.market === 'US') {
    return `gb_${raw.toLowerCase()}`;
  }
  if (sym.endsWith('.SZ')) {
    return `sz${raw}`;
  }
  if (sym.endsWith('.SH') || sym.endsWith('.SS')) {
    return `sh${raw}`;
  }
  if (sym.endsWith('.BJ') || raw.startsWith('8') || raw.startsWith('9')) {
    return `bj${raw}`;
  }
  if (raw.startsWith('6') || raw.startsWith('688')) {
    return `sh${raw}`;
  }
  return `sz${raw}`;
}

/**
 * Fetch real-time minute/daily/weekly OHLC Candlesticks from Sina API
 * (1m, 5m, 15m, 30m, 60m, 1d, 1w)
 */
export async function fetchSinaMinuteKline(
  stock: StockSymbol,
  scale: number,
  datalen: number = 80,
  signal?: AbortSignal
): Promise<KlineBar[]> {
  if (stock.market !== 'CN' || ![1, 5, 15, 30, 60, 120].includes(scale)) return [];
  const symbol = getSinaSymbol(stock);
  const url = `/api/sina-kline/cn/api/jsonp_v2.php/var/CN_MarketData.getKLineData?symbol=${symbol}&scale=${scale}&ma=no&datalen=${datalen}`;

  try {
    const res = await fetch(url, { signal: requestSignal(5000, signal), cache: 'no-store' });
    if (res.ok) {
      const text = await res.text();
      const match = text.match(/var\s*\(\s*(\[[\s\S]*?\])\s*\)/);
      if (match && match[1]) {
        const arr = JSON.parse(match[1]);
        if (Array.isArray(arr) && arr.length > 0) {
          const bars: KlineBar[] = arr.map((item: any) => {
            let dateStr = String(item.day || '').trim();
            // Standardize "2026-10-16 14:00:00" to "2026-10-16 14:00"
            if (dateStr.length === 19 && dateStr.endsWith(':00')) {
              dateStr = dateStr.slice(0, 16);
            }
            return {
              date: dateStr,
              open: Number(item.open),
              high: Number(item.high),
              low: Number(item.low),
              close: Number(item.close),
              volume: Number(item.volume), // Sina already reports shares
              amount: parseFloat(item.amount) || 0,
            };
          });
          return enrichAllIndicators(normalizeBars(bars.map((bar) => ({ ...bar, dataOrigin: 'market', dataProvider: 'sina', adjustment: 'none', volumeUnit: 'shares' }))));
        }
      }
    }
  } catch (err) {
    // An unavailable or cancelled provider must not block another source.
  }
  return [];
}

// In-memory K-line data cache with TTL to eliminate duplicate loading and enable instant rendering
interface KlineCacheEntry {
  response: ApiResponse<KlineResponseData>;
  timestamp: number;
}
const klineMemoryCache = new Map<string, KlineCacheEntry>();
const historyVersions = new Map<string, number>();
let nextHistoryVersion = 0;

export function getCachedKline(
  symbol: string,
  interval: KlineInterval,
  targetPrice?: number,
  allowStale = false
): ApiResponse<KlineResponseData> | null {
  const key = `${symbol}_${interval}`;
  const entry = klineMemoryCache.get(key);
  if (!entry) return null;

  // Validate cached price does not deviate from current target price
  if (targetPrice && targetPrice > 0 && entry.response.data.bars.some((bar) => bar.dataOrigin === 'simulation')) {
    const bars = entry.response.data.bars;
    const points = entry.response.data.minutePoints;
    let cachedLastPrice: number | undefined;
    if (bars && bars.length > 0) {
      cachedLastPrice = bars[bars.length - 1].close;
    } else if (points && points.length > 0) {
      cachedLastPrice = points[points.length - 1].price;
    }
    if (cachedLastPrice && Math.abs(cachedLastPrice - targetPrice) / targetPrice > 0.01) {
      klineMemoryCache.delete(key);
      return null;
    }
  }

  // Keep stale real data visible while a fresh query runs.
  if (Date.now() - entry.timestamp < (allowStale ? 24 * 60 * 60_000 : getKlineRefreshMs(interval))) {
    return entry.response;
  }
  return null;
}

export function setCachedKline(symbol: string, interval: KlineInterval, response: ApiResponse<KlineResponseData>): void {
  const key = `${symbol}_${interval}`;
  klineMemoryCache.set(key, { response, timestamp: Date.now() });
}

export function clearStockKlineCache(symbol?: string): void {
  if (!symbol) {
    klineMemoryCache.clear();
    return;
  }
  for (const key of klineMemoryCache.keys()) {
    if (key.startsWith(`${symbol}_`)) {
      klineMemoryCache.delete(key);
    }
  }
}

export interface LiveQuote {
  symbol?: string;
  timestamp?: string;
  source?: string;
  price: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
  change: number;
  changePercent: number;
  prevClose: number;
  name: string;
  turnoverRate?: number;
  peTTM?: number;
  pb?: number;
  marketCap?: number;
  orderBook?: OrderBook;
}

/**
 * Super lightweight high-frequency quote fetcher (~50-100ms) for incremental polling
 */
export async function fetchLatestQuote(stock: StockSymbol, signal?: AbortSignal): Promise<LiveQuote | null> {
  const code = getTencentCode(stock);
  try {
    const response = await fetch('/api/quote/q=' + code, { signal: requestSignal(3000, signal), cache: 'no-store' });
    if (response.ok) {
      // The same-origin proxy already converts Tencent's GBK bytes to UTF-8.
      const text = await response.text();
      const quote = parseTencentSnapshot(text.split('~'), stock, '腾讯报价');
      if (quote) return quote;
    }
  } catch { /* Try the independent minute gateway. */ }
  try {
    const response = await fetch('/api/minute/appstock/app/minute/query?code=' + code, { signal: requestSignal(3000, signal), cache: 'no-store' });
    if (response.ok) {
      const json = await response.json();
      const fields = json?.data?.[code]?.qt?.[code];
      if (Array.isArray(fields)) return parseTencentSnapshot(fields, stock, '腾讯分时快照');
    }
  } catch { /* Preserve a prior confirmed snapshot; never invent a price. */ }
  return null;
}

/**
 * Super fast batch quote fetcher for the popular stock dropdown list
 */
export async function fetchBatchQuotes(
  stocks: StockSymbol[]
): Promise<Record<string, LiveQuote>> {
  const map: Record<string, LiveQuote> = {};
  await Promise.allSettled(
    stocks.map(async (stock) => {
      try {
        const q = await fetchLatestQuote(stock);
        if (q && q.price > 0) {
          map[stock.symbol] = q;
        }
      } catch {
        // ignore
      }
    })
  );
  return map;
}

export interface MarketIndexQuote {
  name: string;
  code: string;
  point: number;
  change: number;
  percent: number;
}

/**
 * Real-time quotes for major market benchmark indices
 */
export async function fetchRealMarketIndices(): Promise<MarketIndexQuote[]> {
  const indexTargets = [
    { code: 'sh000001', name: '上证指数' },
    { code: 'sz399001', name: '深证成指' },
    { code: 'sz399006', name: '创业板指' },
    { code: 'sh000688', name: '科创50' },
    { code: 'hkHSI', name: '恒生指数' },
    { code: 'us.IXIC', name: '纳斯达克' },
  ];

  const results = await Promise.allSettled(
    indexTargets.map(async (target) => {
      const url = `/api/minute/appstock/app/minute/query?code=${target.code}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) throw new Error('Network error');
      const json = await res.json();
      const qt = json?.data?.[target.code]?.qt?.[target.code];
      if (!qt || qt.length < 33) throw new Error('Empty qt');
      return {
        name: target.name,
        code: target.code,
        point: parseFloat(qt[3]) || 0,
        change: parseFloat(qt[31]) || 0,
        percent: parseFloat(qt[32]) || 0,
      };
    })
  );

  return results
    .filter((r): r is PromiseFulfilledResult<MarketIndexQuote> => r.status === 'fulfilled')
    .map((r) => r.value);
}

/** One price basis and provider per complete history. */
async function fetchEastmoneyKline(stock: StockSymbol, interval: Exclude<KlineInterval, 'timeline'>, signal?: AbortSignal): Promise<KlineBar[]> {
  const config = KLINE_PERIODS[interval];
  const url = `/api/kline/api/qt/stock/kline/get?secid=${getSecId(stock)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=${config.klt}&fqt=0&end=20500101&lmt=${config.count}`;
  try {
    const response = await fetch(url, { signal: requestSignal(6000, signal), cache: 'no-store' });
    if (!response.ok) return [];
    const json = await response.json();
    if (!Array.isArray(json?.data?.klines)) return [];
    const bars = parseEastmoneyBars(json.data.klines, stock.market);
    return enrichAllIndicators(config.rollup ? rollupMonthlyBars(bars, config.rollup) : bars);
  } catch { return []; }
}

/** Kept for callers needing one candle: it never switches to a different provider. */
export async function fetchLatestEastmoneyBar(stock: StockSymbol, interval: KlineInterval): Promise<KlineBar | null> {
  if (interval === 'timeline') return null;
  return (await fetchEastmoneyKline(stock, interval)).at(-1) || null;
}


/** Resolve on the first valid source; a hung/empty provider cannot block a healthy one. */
async function raceAvailable<T>(loaders: Array<(signal: AbortSignal) => Promise<T | null>>, parent?: AbortSignal): Promise<T | null> {
  const controller = new AbortController();
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
  try {
    return await Promise.any(loaders.map(async (load) => {
      const result = await load(signal);
      if (result === null) throw new Error('No market data');
      return result;
    }));
  } catch { return null; }
  finally { controller.abort(); }
}
function requestSignal(milliseconds: number, parent?: AbortSignal): AbortSignal {
  return parent ? AbortSignal.any([parent, AbortSignal.timeout(milliseconds)]) : AbortSignal.timeout(milliseconds);
}
export function getKlineRefreshMs(interval: KlineInterval): number {
  if (interval === 'timeline' || interval === '1m') return 10_000;
  if (interval === '5m' || interval === '15m') return 15_000;
  if (interval === '30m' || interval === '60m' || interval === '120m' || interval === '1d') return 30_000;
  return 60_000;
}

async function fetchTencentKline(stock: StockSymbol, interval: Exclude<KlineInterval, 'timeline'>, signal?: AbortSignal): Promise<KlineBar[]> {
  if (stock.market !== 'CN' || !['1d','1w','1mo','1q','1y'].includes(interval)) return [];
  const period = interval === '1d' ? 'day' : interval === '1w' ? 'week' : 'month';
  const config = KLINE_PERIODS[interval], code = getTencentCode(stock);
  // Empty adjustment suffix requests raw prices. Never accept qfqday/qfqweek/qfqmonth as a substitute.
  const param = [code, period, '', '', config.count, ''].join(',');
  try {
    const response = await fetch('/api/minute/appstock/app/fqkline/get?param=' + encodeURIComponent(param),
      { signal: requestSignal(6000, signal), cache: 'no-store' });
    if (!response.ok) return [];
    const json = await response.json(), raw = json?.data?.[code]?.[period];
    if (!Array.isArray(raw)) return [];
    const bars = parseTencentKlineBars(raw, stock.market);
    return enrichAllIndicators(config.rollup ? rollupMonthlyBars(bars, config.rollup) : bars);
  } catch { return []; }
}
interface MarketKlineSource { bars: KlineBar[]; source: string }
async function fetchKlineSources(stock: StockSymbol, interval: Exclude<KlineInterval, 'timeline'>, signal?: AbortSignal): Promise<MarketKlineSource | null> {
  const suffix = interval === '1y' ? ' · 月线合成年线' : interval === '1q' ? ' · 月线合成季线' : '';
  const loaders: Array<(signal: AbortSignal) => Promise<MarketKlineSource | null>> = [
    async (signal) => {
      const bars = await fetchEastmoneyKline(stock, interval, signal);
      return bars.length ? { bars, source: '东方财富 K 线 · 不复权' + suffix } : null;
    },
  ];
  if (stock.market === 'CN') {
    loaders.push(async (signal) => {
      const isMinute = interval.endsWith('m');
      const bars = isMinute
        ? await fetchSinaMinuteKline(stock, KLINE_PERIODS[interval].klt, KLINE_PERIODS[interval].count, signal)
        : await fetchTencentKline(stock, interval, signal);
      return bars.length ? { bars, source: (isMinute ? '新浪分钟 K 线' : '腾讯 K 线') + ' · 不复权' + suffix } : null;
    });
  }
  return raceAvailable(loaders, signal);
}
/** Requests for the same stock/period share one operation, including force refreshes. */
const pendingKlineRequests = new Map<string, Promise<ApiResponse<KlineResponseData>>>();
export function queryKlineData(stock: StockSymbol, interval: KlineInterval, _apiKey?: string, bypassCache = false): Promise<ApiResponse<KlineResponseData>> {
  const cacheKey = stock.symbol + '_' + interval;
  const pending = pendingKlineRequests.get(cacheKey);
  if (pending) return pending;
  if (!bypassCache) {
    const cached = getCachedKline(stock.symbol, interval);
    if (cached) return Promise.resolve({ ...cached, latencyMs: 1, source: cached.source + ' · 缓存' });
  }
  const request = loadKlineData(stock, interval);
  pendingKlineRequests.set(cacheKey, request);
  void request.finally(() => { if (pendingKlineRequests.get(cacheKey) === request) pendingKlineRequests.delete(cacheKey); });
  return request;
}
async function loadKlineData(stock: StockSymbol, interval: KlineInterval): Promise<ApiResponse<KlineResponseData>> {
  const cacheKey = stock.symbol + '_' + interval;
  const version = ++nextHistoryVersion;
  historyVersions.set(cacheKey, version);
  const startTime = performance.now();
  const save = (data: KlineResponseData, source: string): ApiResponse<KlineResponseData> => {
    const response = { code: 200, message: 'Market data', data, source, latencyMs: Math.round(performance.now() - startTime) };
    if (historyVersions.get(cacheKey) === version) setCachedKline(stock.symbol, interval, response);
    return response;
  };
  if (interval === 'timeline') {
    const intraday = await fetchIntradayMinuteData(stock);
    if (intraday.dataOrigin === 'market') return save({
      bars: [], minutePoints: intraday.points, prevClose: intraday.prevClose, tradeDate: intraday.tradeDate,
    }, intraday.source || '分时行情');
  } else {
    const result = await fetchKlineSources(stock, interval);
    if (result) return save({ bars: result.bars }, result.source);
  }
  const prior = getCachedKline(stock.symbol, interval, undefined, true);
  return { code: 503, message: '行情接口暂不可用', data: prior?.data || { bars: [] },
    latencyMs: Math.round(performance.now() - startTime),
    source: prior ? prior.source + ' · 更新失败，保留上次数据' : '行情暂不可用' };
}
