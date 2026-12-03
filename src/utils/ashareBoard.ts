import type { StockSymbol, MarketType } from '../types/stock';

/** A-share board by code + exchange rules, not official index constituents. */
export type AShareBoardId = 'sse' | 'star' | 'szse' | 'chinext' | 'bse';
export type AShareBoardFilter = 'all' | AShareBoardId;

export interface AShareBoardMeta {
  id: AShareBoardId;
  label: string;
  shortLabel: string;
  official: boolean;
  description?: string;
}

export const ASHARE_BOARD_RULE_NOTE = '按代码与交易所划分，不是指数成分。';

export const ASHARE_BOARD_META: Record<AShareBoardId, AShareBoardMeta> = {
  sse: { id: 'sse', label: '上证', shortLabel: '上证', official: true },
  star: { id: 'star', label: '科创板', shortLabel: '科创板', official: true },
  szse: {
    id: 'szse',
    label: '深主板',
    shortLabel: '深主板',
    official: true,
    description: '含原中小板（000/001/002/003）',
  },
  chinext: { id: 'chinext', label: '创业板', shortLabel: '创业板', official: true },
  bse: { id: 'bse', label: '北交所', shortLabel: '北交所', official: false },
};

/** Official classes first, then a weaker 北交所 chip. */
export const ASHARE_BOARD_FILTERS: Array<AShareBoardFilter> = [
  'all', 'sse', 'star', 'szse', 'chinext', 'bse',
];

export function filterLabel(filter: AShareBoardFilter): string {
  return filter === 'all' ? '全部' : ASHARE_BOARD_META[filter].shortLabel;
}

export function boardLabel(board: AShareBoardId | null | undefined): string {
  return board ? ASHARE_BOARD_META[board].label : '';
}

export interface ParsedAShareSymbol {
  code: string;
  exchange: 'SH' | 'SZ' | 'BJ';
  symbol: string;
}

/**
 * Parse a complete A-share code with optional SH/SZ/BJ prefix or suffix.
 * Bare 6-digit codes infer the exchange from the leading digits.
 */
export function parseAShareSymbol(input: string): ParsedAShareSymbol | null {
  const match = /^(?:(SH|SZ|BJ)[.:]?)?(\d{6})(?:\.(SH|SZ|BJ))?$/i.exec(input.trim());
  if (!match) return null;
  const [, prefix, code, suffix] = match;
  let exchange = (suffix || prefix || '').toUpperCase();
  if (!exchange) {
    if (code.startsWith('6')) exchange = 'SH';
    else if (/^(300|301|000|001|002|003)/.test(code)) exchange = 'SZ';
    else if (/^[489]/.test(code)) exchange = 'BJ';
    else return null;
  }
  if (exchange !== 'SH' && exchange !== 'SZ' && exchange !== 'BJ') return null;
  return { code, exchange, symbol: `${code}.${exchange}` };
}

export function isExactAShareCode(query: string): boolean {
  return parseAShareSymbol(query) !== null;
}

export function classifyAShareBoard(
  symbolOrCode: string,
  market?: MarketType,
): AShareBoardId | null {
  if (market === 'HK' || market === 'US') return null;
  const parsed = parseAShareSymbol(symbolOrCode);
  if (!parsed) return null;
  const { code, exchange } = parsed;
  if (exchange === 'SH') {
    if (/^(688|689)/.test(code)) return 'star';
    if (code.startsWith('6')) return 'sse';
    return null;
  }
  if (exchange === 'SZ') {
    if (/^(300|301)/.test(code)) return 'chinext';
    if (/^(000|001|002|003)/.test(code)) return 'szse';
    return null;
  }
  if (exchange === 'BJ') return 'bse';
  return null;
}

export function classifyStockBoard(stock: Pick<StockSymbol, 'symbol' | 'market'>): AShareBoardId | null {
  return classifyAShareBoard(stock.symbol, stock.market);
}

export function boardMatchesFilter(
  board: AShareBoardId | null,
  filter: AShareBoardFilter,
): boolean {
  if (filter === 'all') return true;
  return board === filter;
}

export function stockMatchesBoardFilter(
  stock: Pick<StockSymbol, 'symbol' | 'market'>,
  filter: AShareBoardFilter,
): boolean {
  return boardMatchesFilter(classifyStockBoard(stock), filter);
}

export interface BoardFilterResult<T> {
  rows: T[];
  exactOverride: T | null;
  exactOutsideFilter: boolean;
}

/**
 * Narrow a list by the current A-share board filter.
 * A complete code is never dropped: it is kept as an exact override
 * so the user can still open it, even when it is outside the filter.
 */
export function applyBoardFilter<T extends Pick<StockSymbol, 'symbol' | 'market' | 'name'>>(
  stocks: T[],
  filter: AShareBoardFilter,
  query = '',
): BoardFilterResult<T> {
  const matching = stocks.filter((stock) => stockMatchesBoardFilter(stock, filter));
  if (filter === 'all') {
    return { rows: matching, exactOverride: null, exactOutsideFilter: false };
  }
  const trimmed = query.trim();
  if (!isExactAShareCode(trimmed)) {
    return { rows: matching, exactOverride: null, exactOutsideFilter: false };
  }
  const parsed = parseAShareSymbol(trimmed)!;
  const exact = stocks.find((stock) => {
    const item = parseAShareSymbol(stock.symbol);
    return item !== null && item.symbol === parsed.symbol;
  }) ?? null;
  if (!exact) {
    return { rows: matching, exactOverride: null, exactOutsideFilter: false };
  }
  if (stockMatchesBoardFilter(exact, filter)) {
    return { rows: matching, exactOverride: null, exactOutsideFilter: false };
  }
  const rows = [exact, ...matching.filter((stock) => stock.symbol !== exact.symbol)];
  return { rows, exactOverride: exact, exactOutsideFilter: true };
}

export function boardOverrideMessage(
  stock: Pick<StockSymbol, 'symbol' | 'name'>,
  filter: AShareBoardFilter,
): string | null {
  if (filter === 'all') return null;
  const board = classifyAShareBoard(stock.symbol);
  const current = filterLabel(filter);
  const actual = board ? boardLabel(board) : '其他市场';
  const code = parseAShareSymbol(stock.symbol)?.symbol || stock.symbol;
  return `${code} 属于${actual}，已按代码打开；当前筛选是${current}。`;
}
