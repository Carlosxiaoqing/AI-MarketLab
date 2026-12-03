import type { IntradayMinutePoint, KlineBar, KlineInterval } from '../types/stock';

export type BrowserMarketRow = KlineBar | (IntradayMinutePoint & { date?: string });

/** Copy the active chart's real data; timeline prices stay prices, never invented OHLC. */
export function getBrowserMarketSnapshot(
  interval: KlineInterval, bars: KlineBar[], minutePoints: IntradayMinutePoint[] = [], tradeDate = '',
): BrowserMarketRow[] {
  if (interval === 'timeline') {
    return minutePoints.filter(point => point.time && Number.isFinite(point.price) && point.price > 0)
      .slice(-5000).map(point => ({ ...point, ...(tradeDate ? { date: tradeDate } : {}) }));
  }
  return bars.filter(bar => bar.dataOrigin === 'market' && bar.date && Number.isFinite(bar.close) && bar.close > 0)
    .slice(-5000).map(bar => ({ ...bar }));
}

export interface BrowserMarketContext {
  symbol: string; name: string; market: string; interval: string; source: string; stale: boolean;
  loadedAt: string | null; snapshotAt: string; timezone: string; currency: string; priceBasis: string;
  volumeUnit: string; rangeStart: string; rangeEnd: string; filename: string;
}
export function buildBrowserMarketContext(
  stock: { symbol: string; name: string; market: string }, interval: KlineInterval, rows: BrowserMarketRow[],
  options: { source?: string; stale?: boolean; loadedAt?: string | null } = {}, now = new Date(),
): BrowserMarketContext {
  const range = (row?: BrowserMarketRow) => !row ? '' : 'time' in row ? [row.date, row.time].filter(Boolean).join(' ') : row.date;
  const units = new Set(rows.map(row => row.volumeUnit || 'unknown'));
  const priceBasis = interval === 'timeline' ? '分时成交价' : rows.length && rows.every(row => 'adjustment' in row && row.adjustment === 'none') ? '不复权' : '未提供';
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(now).replaceAll('-', '');
  const stem = [stock.name, stock.symbol, interval, date].join('_').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 150);
  return { symbol: stock.symbol.slice(0, 40), name: stock.name.slice(0, 80), market: stock.market, interval,
    source: (options.source || '未提供').slice(0, 200), stale: Boolean(options.stale), loadedAt: options.loadedAt || null,
    snapshotAt: now.toISOString(), timezone: stock.market === 'US' ? 'America/New_York' : stock.market === 'HK' ? 'Asia/Hong_Kong' : 'Asia/Shanghai',
    currency: stock.market === 'US' ? 'USD' : stock.market === 'HK' ? 'HKD' : 'CNY', priceBasis,
    volumeUnit: units.size === 1 && units.has('shares') ? '股' : '源单位 / 见各行 volumeUnit', rangeStart: range(rows[0]), rangeEnd: range(rows.at(-1)),
    filename: (stem || '行情分析') + '.xlsx' };
}
