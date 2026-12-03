import type { StockSymbol } from '../types/stock';
import { searchStocksInstant, searchStocksOnline } from './quantdashService';
import { MarketApiError, QuantDashMarketClient } from './authenticatedMarketService';
import { buildReport } from '../unusualActivity/engine';
import { classifyBoard, normalizeCode } from '../unusualActivity/rules';

export type UnusualActivityReport = ReturnType<typeof buildReport>;

export class MultipleMatchesError extends Error {
  constructor(public matches: StockSymbol[]) {
    super('找到多个匹配标的，请从搜索建议中选择。');
  }
}

/** Keep only沪深北 A 股 that the rule engine can classify. */
export function asAShare(stock: StockSymbol): StockSymbol | null {
  const symbol = normalizeCode(stock.symbol);
  if (!symbol) return null;
  try {
    classifyBoard(symbol);
    return symbol === stock.symbol ? stock : { ...stock, symbol };
  } catch {
    return null;
  }
}

export function searchASharesInstant(query: string): StockSymbol[] {
  return searchStocksInstant(query).map(asAShare).filter((row): row is StockSymbol => Boolean(row));
}

export async function searchASharesOnline(query: string, signal?: AbortSignal): Promise<StockSymbol[]> {
  const rows = await searchStocksOnline(query, signal);
  return rows.map(asAShare).filter((row): row is StockSymbol => Boolean(row));
}

function pickSymbol(query: string, matches: StockSymbol[]): { symbol: string; name: string } {
  const exact = matches.filter((row) => row.name === query || row.symbol.toUpperCase() === query.toUpperCase());
  if (exact.length === 1) return { symbol: exact[0].symbol, name: exact[0].name };
  if (matches.length === 1) return { symbol: matches[0].symbol, name: matches[0].name };
  if (matches.length > 1) throw new MultipleMatchesError(matches);
  throw new Error('没有找到该股票，请检查代码或名称');
}

export async function resolveAShareQuery(query: string, signal?: AbortSignal): Promise<{ symbol: string; name: string }> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length > 40) throw new Error('请输入 1 至 40 个字符的股票代码或名称');
  const direct = normalizeCode(trimmed);
  if (direct) {
    try {
      classifyBoard(direct);
    } catch (error) {
      throw error instanceof Error ? error : new Error('仅支持沪深北 A 股');
    }
    return { symbol: direct, name: trimmed };
  }
  let matches = searchASharesInstant(trimmed);
  try {
    matches = await searchASharesOnline(trimmed, signal);
  } catch {
    // Keep instant local matches when the public suggest endpoint is unavailable.
  }
  const picked = pickSymbol(trimmed, matches);
  const symbol = normalizeCode(picked.symbol) || picked.symbol;
  classifyBoard(symbol);
  return { symbol, name: picked.name };
}

export async function loadUnusualActivityReport(
  apiKey: string,
  query: string,
  signal?: AbortSignal,
): Promise<UnusualActivityReport> {
  if (!apiKey.trim()) throw new MarketApiError(401);
  const selected = await resolveAShareQuery(query, signal);
  const rule = classifyBoard(selected.symbol);
  const client = new QuantDashMarketClient(apiKey, signal);
  try {
    const instrument = await client.instrument(selected.symbol);
    if (!instrument) throw new Error('没有找到该股票，请检查代码或名称');
    const [stockRows, indexRows] = await Promise.all([
      client.forwardDailyBars(selected.symbol),
      client.forwardDailyBars(rule.benchmark_symbol),
    ]);
    return buildReport({
      symbol: selected.symbol,
      name: instrument.name || selected.name || selected.symbol,
      rule,
      stock_rows: stockRows,
      index_rows: indexRows,
      listing_date: instrument.listing_date,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('共同交易日不足')) throw error;
    throw error;
  } finally {
    client.dispose();
  }
}
