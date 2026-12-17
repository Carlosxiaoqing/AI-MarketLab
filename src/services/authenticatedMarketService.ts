import type { StockSymbol, KlineInterval, KlineBar } from '../types/stock';
import type { LiveQuote, KlineResponseData, ApiResponse } from './quantdashService';
import type { RawBar } from '../unusualActivity/engine';
import { unpackBars } from '../unusualActivity/bars';
import { normalizeBars } from '../utils/marketData';
import { enrichAllIndicators } from '../utils/indicators';

export const MARKET_POLL_MS = 60_000;
export const INDEX_STOCKS = [
  { symbol: '000001.SH', name: '上证指数' }, { symbol: '399001.SZ', name: '深证成指' },
  { symbol: '399006.SZ', name: '创业板指' }, { symbol: '000688.SH', name: '科创50' },
].map(stock => ({ ...stock, market: 'CN' as const }));
type Instrument = Pick<StockSymbol, 'symbol' | 'market' | 'name'>;
export function apiSymbol(stock: Pick<StockSymbol, 'symbol' | 'market'>): string {
  const symbol = stock.symbol.toUpperCase();
  if (!/^[A-Z0-9._-]{1,40}$/.test(symbol)) throw new MarketApiError(400);
  return stock.market === 'US' && !symbol.endsWith('.US') ? symbol + '.US' : symbol.replace(/\.SS$/, '.SH');
}
export function apiPeriod(interval: KlineInterval): string {
  return ({ timeline: '1m', '120m': '60m', '1mo': '1M', '1q': '1Q', '1y': '1Y' } as Record<string,string>)[interval] || interval;
}
export class MarketApiError extends Error {
  constructor(public status: number, public retryMs = 0) {
    super(status === 401 ? '行情密钥无效或已失效，请检查后重新设置。' : status === 403 ? '当前 Key 无权访问此行情，请检查套餐权限和接口范围。'
      : status === 429 ? '请求频率暂时受限，请查看套餐支持范围并稍后重试。' : status === 400 ? '当前标的或周期不受支持，请改用日K后重试。'
      : status === 422 ? '行情返回格式不完整，未使用其他来源替代。' : 'QuantDash 行情暂不可用，请稍后手动查询。');
  }
}
const numeric = (v: unknown): number | undefined => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const nonnegative = (v: unknown) => Math.max(0, numeric(v) ?? 0);
export function marketDate(timestamp: number, market: string, time = false): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: market === 'US' ? 'America/New_York' : market === 'HK' ? 'Asia/Hong_Kong' : 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit', ...(time ? { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' as const } : {}) }).formatToParts(new Date(timestamp));
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}` + (time ? ` ${get('hour')}:${get('minute')}:${get('second')}` : '');
}
/** The API timestamps are milliseconds, and all volume values stay in API units. */
export function parseApiBars(data: any, stock: Instrument, interval: KlineInterval): KlineBar[] {
  const fields = ['timestamp', 'open', 'high', 'low', 'close', 'volume'];
  if (!data || fields.some(field => !Array.isArray(data[field])) || data.timestamp.length > 10000
    || fields.some(field => data[field].length !== data.timestamp.length)) throw new MarketApiError(422);
  const bars: KlineBar[] = [];
  for (let i = 0; i < data.timestamp.length; i++) {
    const timestamp = numeric(data.timestamp[i]);
    if (!timestamp || timestamp < 946684800000 || timestamp > 4102444800000) continue;
    const date = marketDate(timestamp, stock.market, interval.endsWith('m') || interval === 'timeline').slice(0, interval.endsWith('m') || interval === 'timeline' ? 16 : 10);
    const amount = numeric(data.amount?.[i]);
    bars.push({ date, open: data.open[i], high: data.high[i], low: data.low[i], close: data.close[i], volume: data.volume[i],
      amount: amount !== undefined && amount >= 0 ? amount : 0, amountAvailable: amount !== undefined && amount >= 0,
      previousClose: numeric(data.prev_close?.[i]), dataOrigin: 'market', dataProvider: 'quantdash', adjustment: 'none', volumeUnit: 'source' });
  }
  const valid = normalizeBars(bars);
  if (data.timestamp.length && !valid.length) throw new MarketApiError(422);
  if (interval !== '120m') return enrichAllIndicators(valid);
  // Two actual hourly candles per market date; the last group can be incomplete.
  const grouped: KlineBar[] = [];
  let day = '', index = 0;
  for (const bar of valid) {
    if (bar.date.slice(0,10) !== day) { day = bar.date.slice(0,10); index = 0; }
    if (index++ % 2 === 0) grouped.push({ ...bar });
    else {
      const previous = grouped.at(-1)!;
      Object.assign(previous, { close: bar.close, high: Math.max(previous.high, bar.high), low: Math.min(previous.low, bar.low),
        volume: previous.volume + bar.volume, amount: previous.amount + bar.amount, amountAvailable: previous.amountAvailable && bar.amountAvailable });
    }
  }
  return enrichAllIndicators(grouped);
}
export function parseApiQuote(raw: any, stock: Instrument): LiveQuote | null {
  const price = numeric(raw?.last_price), previous = numeric(raw?.prev_close), timestamp = numeric(raw?.timestamp);
  if (raw?.symbol !== apiSymbol(stock) || !price || price <= 0 || !previous || previous <= 0 || !timestamp || timestamp < 946684800000 || timestamp > 4102444800000) return null;
  const change = +(price - previous).toFixed(4);
  return { symbol: stock.symbol, name: typeof raw.ext?.name === 'string' ? raw.ext.name : stock.name,
    source: 'QuantDash API', timestamp: marketDate(timestamp, stock.market, true), price, prevClose: previous,
    open: nonnegative(raw.open), high: nonnegative(raw.high), low: nonnegative(raw.low),
    volume: nonnegative(raw.volume), amount: nonnegative(raw.amount), change, changePercent: +(change / previous * 100).toFixed(2),
    turnoverRate: numeric(raw.ext?.turnover_rate) };
}

/** One page/key session. No durable storage, shared response cache, public-data fallback or overlapping timers. */
export class QuantDashMarketClient {
  private controller = new AbortController();
  private unauthorized = false;
  private retryAt = 0;
  private forbidden = new Set<string>();
  constructor(private key: string, private externalSignal?: AbortSignal) {}
  dispose() { this.controller.abort(); this.key = ''; }
  playground(mode: string, params: Record<string,string>) {
    if (mode !== 'quotes' && mode !== 'klines') throw new MarketApiError(400);
    return this.read('/v1/'+mode,params);
  }
  private async read(path: string, params: Record<string,string>): Promise<any> {
    if (!this.key || this.unauthorized) throw new MarketApiError(401);
    const target = 'https://api.quantdash.net' + path + '?' + new URLSearchParams(params);
    if (this.forbidden.has(target)) throw new MarketApiError(403);
    if (Date.now() < this.retryAt) throw new MarketApiError(429, this.retryAt - Date.now());
    const response = await fetch('/api/market/http', { method: 'POST', cache: 'no-store', credentials: 'same-origin',
      signal: AbortSignal.any([this.controller.signal, ...(this.externalSignal ? [this.externalSignal] : []), AbortSignal.timeout(20000)]),
      headers: { 'Content-Type': 'application/json', 'X-QuantDash-Client': 'web-market' },
      body: JSON.stringify({ method: 'GET', url: target, headers: { 'X-API-Key': this.key, Accept: 'application/json' } }) });
    const envelope = await response.json().catch(() => null);
    let payload: any = null;
    if (response.ok && typeof envelope?.body === 'string') {
      try { payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(envelope.body), char => char.charCodeAt(0)))); } catch { if (envelope.status === 200) throw new MarketApiError(422); }
    }
    const status = response.ok ? envelope?.status : response.status;
    if (status !== 200) {
      if (status === 401) this.unauthorized = true;
      if (status === 403) this.forbidden.add(target);
      const retryMs = status === 429 ? Math.max(1000, Math.min(300000, numeric(payload?.retry_after_ms)
        ?? (Number(envelope?.headers?.['retry-after'] || response.headers.get('Retry-After')) * 1000 || 60000))) : 0;
      if (retryMs) this.retryAt = Date.now() + retryMs;
      throw new MarketApiError(typeof status === 'number' ? status : 502, retryMs);
    }
    if (!payload || !Object.hasOwn(payload, 'data')) throw new MarketApiError(422);
    if (typeof payload.code === 'number' && payload.code !== 0 && payload.code !== 200) {
      throw new MarketApiError([401, 403, 429].includes(payload.code) ? payload.code : 422);
    }
    return payload.data;
  }
  async quotes(stocks: Instrument[]): Promise<Record<string,LiveQuote>> {
    const unique = [...new Map(stocks.map(stock => [apiSymbol(stock), stock])).values()].slice(0,20);
    const data = await this.read('/v1/quotes', { symbols: unique.map(apiSymbol).join(',') });
    if (!Array.isArray(data)) throw new MarketApiError(422);
    const result: Record<string,LiveQuote> = {};
    for (const stock of unique) {
      const quote = parseApiQuote(data.find(row => row?.symbol === apiSymbol(stock)), stock);
      if (quote) result[stock.symbol] = quote;
    }
    return result;
  }
  async history(stock: Instrument, interval: KlineInterval): Promise<ApiResponse<KlineResponseData>> {
    const start = performance.now();
    const params: Record<string,string> = { symbol: apiSymbol(stock), period: apiPeriod(interval), count: interval === '120m' ? '1000' : interval === 'timeline' ? '1000' : '240' };
    if (interval !== 'timeline') params.adjust = 'none';
    const data = await this.read(interval === 'timeline' ? '/v1/klines/intraday' : '/v1/klines', params);
    const bars = parseApiBars(data, stock, interval);
    let chart: KlineResponseData = { bars };
    if (interval === 'timeline') {
      const day = bars.at(-1)?.date.slice(0,10) || '';
      const points = bars.filter(bar => bar.date.startsWith(day)).map(bar => ({ time: bar.date.slice(11,16), price: bar.close, avgPrice: 0,
        hasVwap: false, volume: bar.volume, amount: bar.amount, amountAvailable: bar.amountAvailable, volumeUnit: 'source' as const, change: 0, changePercent: 0 }));
      chart = { bars: [], minutePoints: points, tradeDate: day };
    }
    return { code: 200, message: 'MarketLab market data', data: chart,
      source: 'QuantDash API · ' + (interval === 'timeline' ? '当日分钟收盘价' : '不复权') + (interval === '120m' ? ' · 60分钟线每2根合成' : ''),
      latencyMs: Math.round(performance.now() - start) };
  }
  /** Instrument name and listing date for A-share unusual-activity reports. */
  async instrument(symbol: string): Promise<{ name: string; listing_date: string | null } | null> {
    const data = await this.read('/v1/instruments', { symbols: apiSymbol({ symbol, market: 'CN' }) });
    if (!Array.isArray(data)) throw new MarketApiError(422);
    const row = data[0];
    if (!row) return null;
    const name = typeof row.ext?.name === 'string' && row.ext.name
      ? row.ext.name
      : (typeof row.name === 'string' && row.name ? row.name : symbol);
    const listing = row.ext?.listing_date;
    return { name, listing_date: listing ? String(listing).slice(0, 10) : null };
  }
  /** Forward-adjusted daily closes used by the unusual-activity rule engine. */
  async forwardDailyBars(symbol: string): Promise<RawBar[]> {
    const data = await this.read('/v1/klines', {
      symbol: apiSymbol({ symbol, market: 'CN' }), period: '1d', count: '75', adjust: 'forward',
    });
    return unpackBars(data);
  }
}

export async function validateMarketApiKey(key: string, signal?: AbortSignal): Promise<void> {
  const client = new QuantDashMarketClient(key.trim(), signal);
  try {
    await client.quotes([{ symbol: '600519.SH', name: '贵州茅台', market: 'CN' }]);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof MarketApiError) throw error;
    throw new Error('暂时无法连接行情验证服务，请检查网络后重试。');
  } finally {
    client.dispose();
  }
}

export function retryDelay(error: unknown, failures: number): number {
  if (error instanceof MarketApiError) {
    if (error.status === 401 || error.status === 403 || error.status === 400) return Infinity;
    if (error.status === 429) return error.retryMs > 0 ? error.retryMs : MARKET_POLL_MS;
  }
  return Math.max(MARKET_POLL_MS, Math.min(120000, 1000 * 2 ** Math.min(failures,7)));
}
