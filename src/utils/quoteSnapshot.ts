import type { StockSymbol, KlineBar } from '../types/stock';
import type { LiveQuote } from '../services/quantdashService';
import { enrichAllIndicators } from './indicators';

export function getTencentSymbol(stock: StockSymbol): string {
  const symbol = stock.symbol.toUpperCase(), raw = symbol.replace(/\.(SH|SS|SZ|HK|BJ)$/, '');
  if (stock.market === 'HK') return 'hk' + raw.padStart(5, '0');
  if (stock.market === 'US') return 'us' + raw;
  if (symbol.endsWith('.SZ')) return 'sz' + raw;
  if (/\.(SH|SS)$/.test(symbol)) return 'sh' + raw;
  if (symbol.endsWith('.BJ') || /^[89]/.test(raw)) return 'bj' + raw;
  return (/^6/.test(raw) || raw === '000001' ? 'sh' : 'sz') + raw;
}
export function getEastmoneyId(stock: StockSymbol): string {
  const symbol = stock.symbol.toUpperCase(), raw = symbol.replace(/\.(SH|SS|SZ|HK|BJ)$/, '');
  if (stock.market === 'CN' && symbol.endsWith('.SZ')) return '0.' + raw;
  if (stock.market === 'CN' && /\.(SH|SS)$/.test(symbol)) return '1.' + raw;
  if (stock.quoteId) return stock.quoteId;
  if (stock.market === 'HK') return '116.' + raw;
  if (stock.market === 'US') return '105.' + raw;
  return (/^6/.test(raw) || raw === '000001' ? '1.' : '0.') + raw;
}
const number = (value: unknown): number | undefined => {
  if (value === null || value === undefined || String(value).trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};
const positive = (value: unknown) => { const parsed = number(value); return parsed !== undefined && parsed > 0 ? parsed : undefined; };
const nonnegative = (value: unknown) => { const parsed = number(value); return parsed !== undefined && parsed >= 0 ? parsed : 0; };
const timeKey = (value?: string) => {
  const digits = value?.replace(/\D/g, '') || '';
  return digits.length >= 14 ? digits.slice(0, 14) : '';
};
export function formatQuoteTime(value?: string): string {
  const digits = timeKey(value);
  return digits ? `${digits.slice(0,4)}-${digits.slice(4,6)}-${digits.slice(6,8)} ${digits.slice(8,10)}:${digits.slice(10,12)}:${digits.slice(12,14)}` : value || '接口未提供时间';
}
export function hasConfirmedQuote(stock: StockSymbol): boolean {
  return (stock.quoteStatus === 'live' || stock.quoteStatus === 'stale') && stock.price > 0;
}
// Never combine a catalog price with an upstream percentage.
export function parseTencentSnapshot(fields: unknown[], stock: StockSymbol, source = '腾讯报价'): LiveQuote | null {
  if (fields.length < 35) return null;
  const raw = stock.symbol.toUpperCase().replace(/\.(SH|SS|SZ|HK|BJ)$/, '');
  const code = String(fields[2] || '').toUpperCase();
  const normalize = (value: string) => /^\d+$/.test(value) ? String(Number(value)) : value;
  if (normalize(code) !== normalize(raw)) return null;
  const price = positive(fields[3]), prevClose = positive(fields[4]);
  if (price === undefined || prevClose === undefined) return null;
  const open = nonnegative(fields[5]), high = positive(fields[33]) ?? price, low = positive(fields[34]) ?? price;
  const change = +(price - prevClose).toFixed(4);
  const timestamp = String(fields[30] || '').trim();
  const quote: LiveQuote = {
    symbol: stock.symbol, source, timestamp, name: String(fields[1] || stock.name),
    price, prevClose, open, high, low, volume: nonnegative(fields[6]) * (stock.market === 'CN' ? 100 : 1),
    // A-share quote field 37 is in ten-thousand currency units.
    amount: nonnegative(fields[37]) * (stock.market === 'CN' ? 10000 : 1),
    change, changePercent: +(change / prevClose * 100).toFixed(2),
    turnoverRate: number(fields[38]), peTTM: number(fields[39]), marketCap: number(fields[45]), pb: number(fields[46]),
  };
  if (stock.market !== 'US') {
    const bids = [9, 11, 13, 15, 17].map((i) => ({ price: positive(fields[i]), volume: nonnegative(fields[i + 1]) })).filter((item) => item.price !== undefined);
    const asks = [27, 25, 23, 21, 19].map((i) => ({ price: positive(fields[i]), volume: nonnegative(fields[i + 1]) })).filter((item) => item.price !== undefined);
    if (bids.length && asks.length) {
      const maxVolume = Math.max(1, ...bids.map((b) => b.volume), ...asks.map((a) => a.volume));
      quote.orderBook = { dataOrigin: 'market', timestamp: formatQuoteTime(timestamp),
        bids: bids.map((item) => ({ price: item.price!, volume: item.volume, ratio: item.volume / maxVolume })),
        asks: asks.map((item) => ({ price: item.price!, volume: item.volume, ratio: item.volume / maxVolume })) };
    }
  }
  return quote;
}
export function applyQuoteSnapshot(stock: StockSymbol, quote: LiveQuote): StockSymbol {
  if ((quote.symbol && quote.symbol !== stock.symbol) || !Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.prevClose) || quote.prevClose <= 0) return stock;
  const previousTime = timeKey(stock.quoteTimestamp), incomingTime = timeKey(quote.timestamp);
  if (previousTime && (!incomingTime || incomingTime < previousTime)) return stock;
  const change = +(quote.price - quote.prevClose).toFixed(4);
  return { ...stock, name: quote.name || stock.name, price: quote.price, prevClose: quote.prevClose,
    change, changePercent: +(change / quote.prevClose * 100).toFixed(2),
    open: quote.open, high: quote.high, low: quote.low, volume: quote.volume, amount: quote.amount,
    turnoverRate: quote.turnoverRate ?? 0, peTTM: quote.peTTM ?? 0, pb: quote.pb ?? 0, marketCap: quote.marketCap ?? 0,
    quoteStatus: 'live', quoteTimestamp: quote.timestamp, quoteSource: quote.source || '行情报价' };
}
export function markQuoteFailure(stock: StockSymbol): StockSymbol {
  return { ...stock, quoteStatus: hasConfirmedQuote(stock) ? 'stale' : 'unavailable' };
}
// Historical candles update the chart only. They never update a quote snapshot.
export function mergeAuthoritativeBar(bars: KlineBar[], incoming: KlineBar): KlineBar[] {
  if (!bars.length || !incoming.date || ![incoming.open, incoming.high, incoming.low, incoming.close, incoming.volume].every(Number.isFinite)
    || Math.min(incoming.open, incoming.low, incoming.close) <= 0 || incoming.volume < 0
    || incoming.high < Math.max(incoming.open, incoming.close) || incoming.low > Math.min(incoming.open, incoming.close)) return bars;
  const last = bars.at(-1)!;
  if (incoming.date < last.date) return bars;
  const bar: KlineBar = { ...incoming, dataOrigin: 'market' };
  return enrichAllIndicators(incoming.date === last.date ? [...bars.slice(0, -1), bar] : [...bars.slice(-99), bar]);
}
