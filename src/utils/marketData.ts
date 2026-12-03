import type { KlineBar, KlineInterval, MarketType, IntradayMinutePoint } from '../types/stock';

// Quotes are unadjusted. Every history request uses the same basis.
export const KLINE_PERIODS: Record<Exclude<KlineInterval, 'timeline'>, { klt: number; count: number; rollup?: '1q' | '1y' }> = {
  '1m': { klt: 1, count: 240 }, '5m': { klt: 5, count: 120 },
  '15m': { klt: 15, count: 120 }, '30m': { klt: 30, count: 120 },
  '60m': { klt: 60, count: 120 }, '120m': { klt: 120, count: 120 },
  '1d': { klt: 101, count: 120 }, '1w': { klt: 102, count: 120 },
  '1mo': { klt: 103, count: 120 },
  // 105 is HALF-YEAR. Roll up monthly candles explicitly, including the current partial period.
  '1q': { klt: 103, count: 360, rollup: '1q' },
  '1y': { klt: 103, count: 1200, rollup: '1y' },
};
export function validBarDate(date: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(date);
  if (!match) return false;
  const [, y, m, d, h = '00', min = '00'] = match;
  const time = new Date(Date.UTC(+y, +m - 1, +d));
  return time.getUTCFullYear() === +y && time.getUTCMonth() === +m - 1 && time.getUTCDate() === +d && +h < 24 && +min < 60;
}
export function validBar(bar: KlineBar): boolean {
  return validBarDate(bar.date) && [bar.open, bar.high, bar.low, bar.close, bar.volume, bar.amount].every(Number.isFinite)
    && Math.min(bar.open, bar.high, bar.low, bar.close) > 0 && bar.volume >= 0 && bar.amount >= 0
    && bar.high >= Math.max(bar.open, bar.close, bar.low) && bar.low <= Math.min(bar.open, bar.close);
}
export function normalizeBars(bars: KlineBar[]): KlineBar[] {
  const unique = new Map<string, KlineBar>();
  for (const bar of bars) if (validBar(bar)) unique.set(bar.date, bar);
  return [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));
}
export function parseEastmoneyBars(lines: unknown[], market: MarketType): KlineBar[] {
  return normalizeBars(lines.filter((line): line is string => typeof line === 'string').map((line) => {
    const p = line.split(',');
    const n = (i: number) => p[i]?.trim() ? Number(p[i]) : NaN;
    const change = p[9]?.trim() ? Number(p[9]) : NaN;
    const previousClose = Number.isFinite(change) && n(2) - change > 0 ? n(2) - change : undefined;
    return { date: p[0], previousClose, open: n(1), close: n(2), high: n(3), low: n(4),
      volume: n(5) * (market === 'CN' ? 100 : 1), amount: n(6),
      volumeUnit: market === 'CN' ? 'shares' : 'source',
      dataOrigin: 'market', dataProvider: 'eastmoney', adjustment: 'none' };
  }));
}
export function calendarPeriodKey(date: string, interval: KlineInterval): string {
  if (interval === '1y') return date.slice(0, 4);
  if (interval === '1q') return date.slice(0, 4) + '-' + Math.floor((+date.slice(5, 7) - 1) / 3);
  if (interval === '1mo') return date.slice(0, 7);
  if (interval === '1w') {
    const day = new Date(date.slice(0, 10) + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
    return day.toISOString().slice(0, 10);
  }
  return interval === '1d' ? date.slice(0, 10) : date;
}
export function rollupMonthlyBars(monthly: KlineBar[], interval: '1q' | '1y'): KlineBar[] {
  const result: KlineBar[] = [];
  let key = '';
  for (const bar of normalizeBars(monthly)) {
    const nextKey = calendarPeriodKey(bar.date, interval);
    if (nextKey !== key) { result.push({ ...bar }); key = nextKey; continue; }
    const previous = result[result.length - 1];
    result[result.length - 1] = { ...previous, date: bar.date, close: bar.close,
      high: Math.max(previous.high, bar.high), low: Math.min(previous.low, bar.low),
      volume: previous.volume + bar.volume, amount: previous.amount + bar.amount };
  }
  return result.slice(-120);
}
export function parseTencentMinutePoints(rows: unknown[], prevClose: number, market: MarketType): IntradayMinutePoint[] {
  if (!(prevClose > 0)) return [];
  const cumulative = new Map<string, { price: number; volume: number; amount?: number }>();
  for (const row of rows) {
    if (typeof row !== 'string') continue;
    const [rawTime, rawPrice, rawVolume, rawAmount] = row.trim().split(/\s+/);
    const time = /^\d{4}$/.test(rawTime) ? rawTime.slice(0, 2) + ':' + rawTime.slice(2) : rawTime;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
    // These timestamps come from the exchange feed, never the computer clock.
    if (market === 'CN' && !((time >= '09:30' && time <= '11:30') || (time >= '13:00' && time <= '15:00'))) continue;
    const price = Number(rawPrice), volume = Number(rawVolume) * (market === 'CN' ? 100 : 1);
    const parsedAmount = rawAmount === undefined ? NaN : Number(rawAmount);
    const amount = Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : undefined;
    if (![price, volume].every(Number.isFinite) || price <= 0 || volume < 0) continue;
    cumulative.set(time, { price, volume, amount });
  }
  let lastVolume = 0;
  let lastAmount: number | undefined = 0;
  return [...cumulative.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([time, item]) => {
    if (item.volume < lastVolume) return [];
    const amountAvailable = item.amount !== undefined && lastAmount !== undefined && item.amount >= lastAmount;
    const volume = item.volume - lastVolume, amount = amountAvailable ? item.amount! - lastAmount! : 0;
    lastVolume = item.volume; lastAmount = item.amount;
    const change = +(item.price - prevClose).toFixed(4);
    return [{ time, price: item.price, avgPrice: item.volume > 0 && item.amount !== undefined && item.amount > 0 ? item.amount / item.volume : item.price,
      hasVwap: item.volume > 0 && item.amount !== undefined && item.amount > 0, amountAvailable,
      volume, amount, change, changePercent: +(change / prevClose * 100).toFixed(2),
      volumeUnit: market === 'CN' ? 'shares' as const : 'source' as const }];
  });
}
export function formatChartVolume(volume: number, market: MarketType, unit?: 'shares' | 'source'): string {
  if (market === 'CN' && unit !== 'source') return (volume / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '手';
  return volume.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + (unit === 'source' ? '（源单位）' : '股');
}

export function candleChange(bar: KlineBar, previous?: KlineBar): { amount: number; percent: number; basis: 'previousClose' | 'open' } {
  const prior = bar.previousClose && bar.previousClose > 0 ? bar.previousClose : previous?.close;
  const base = prior || bar.open;
  const amount = +(bar.close - base).toFixed(4);
  return { amount, percent: base > 0 ? +(amount / base * 100).toFixed(2) : 0, basis: prior ? 'previousClose' : 'open' };
}
export const TIMELINE_AXES: Record<MarketType, { minutes: number; ticks: [number, string][] }> = {
  CN: { minutes: 240, ticks: [[0,'09:30'],[60,'10:30'],[120,'11:30/13:00'],[180,'14:00'],[240,'15:00']] },
  HK: { minutes: 330, ticks: [[0,'09:30'],[90,'11:00'],[150,'12:00/13:00'],[240,'14:30'],[330,'16:00']] },
  US: { minutes: 390, ticks: [[0,'09:30'],[90,'11:00'],[210,'13:00'],[300,'14:30'],[390,'16:00']] },
};
export function timelineOffset(time: string, market: MarketType): number | null {
  const [hour, minute] = time.split(':').map(Number), total = hour * 60 + minute;
  if (!Number.isFinite(total) || total < 570) return null;
  if (market === 'US') return total <= 960 ? total - 570 : null;
  const morningEnd = market === 'CN' ? 690 : 720, close = market === 'CN' ? 900 : 960;
  if (total <= morningEnd) return total - 570;
  if (total >= 780 && total <= close) return morningEnd - 570 + total - 780;
  return null;
}
export function nearestTimelineIndex(points: IntradayMinutePoint[], offset: number, market: MarketType): number {
  if (!points.length || offset < 0) return -1;
  let nearest = -1, distance = Infinity;
  points.forEach((point, index) => {
    const minute = timelineOffset(point.time, market);
    if (minute !== null && Math.abs(minute - offset) < distance) { nearest = index; distance = Math.abs(minute - offset); }
  });
  return nearest;
}

/** Tencent raw day/week/month tuples: date, open, close, high, low, volume (CN lots). */
export function parseTencentKlineBars(rows: unknown[], market: MarketType): KlineBar[] {
  return normalizeBars(rows.filter((row): row is unknown[] => Array.isArray(row)).map((row): KlineBar => {
    const numeric = (index: number) => row[index] !== undefined && String(row[index]).trim() !== '' ? Number(row[index]) : NaN;
    return { date: String(row[0] || ''), open: numeric(1), close: numeric(2), high: numeric(3), low: numeric(4),
      volume: numeric(5) * (market === 'CN' ? 100 : 1), amount: 0, amountAvailable: false,
      dataOrigin: 'market', dataProvider: 'tencent', adjustment: 'none', volumeUnit: market === 'CN' ? 'shares' : 'source' };
  }));
}
