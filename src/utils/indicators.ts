import { KlineBar } from '../types/stock';

/**
 * Calculates exponential moving average for a series
 */
function calculateEMA(values: number[], period: number): number[] {
  const ema: number[] = [];
  const k = 2 / (period + 1);

  let currentEma = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    if (i === 0) {
      currentEma = values[0];
    } else {
      currentEma = values[i] * k + currentEma * (1 - k);
    }
    ema.push(currentEma);
  }
  return ema;
}

/**
 * Calculates RSI (Relative Strength Index) for a given period
 */
function calculateRSI(closes: number[], period: number): (number | undefined)[] {
  const rsi: (number | undefined)[] = [];
  if (closes.length <= period) {
    return closes.map(() => undefined);
  }

  const gains: number[] = [];
  const losses: number[] = [];

  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    gains.push(diff > 0 ? diff : 0);
    losses.push(diff < 0 ? -diff : 0);
  }

  // Initial average gain/loss
  let avgGain = gains.slice(0, period).reduce((a, b) => a + b, 0) / period;
  let avgLoss = losses.slice(0, period).reduce((a, b) => a + b, 0) / period;

  // Fill initial undefined
  for (let i = 0; i < period; i++) {
    rsi.push(undefined);
  }

  let rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  rsi.push(avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : +(100 - 100 / (1 + rs)).toFixed(2));

  for (let i = period + 1; i < closes.length; i++) {
    const gain = gains[i - 1];
    const loss = losses[i - 1];

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    const rsiVal = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : +(100 - 100 / (1 + rs)).toFixed(2);
    rsi.push(rsiVal);
  }

  return rsi;
}

/**
 * Enriches Kline bars with technical indicators:
 * - MA: MA5, MA10, MA20, MA60
 * - BOLL: Upper, Mid, Lower (20 periods, 2 std deviations)
 * - MACD: DIF (EMA12 - EMA26), DEA (EMA9 of DIF), MACD histogram (2 * (DIF - DEA))
 * - RSI: RSI6, RSI12, RSI24
 */
export function enrichAllIndicators(bars: KlineBar[]): KlineBar[] {
  if (!bars || bars.length === 0) return [];

  const closes = bars.map((b) => b.close);

  // 1. Moving Averages
  const ma5: (number | undefined)[] = [];
  const ma10: (number | undefined)[] = [];
  const ma20: (number | undefined)[] = [];
  const ma60: (number | undefined)[] = [];

  for (let i = 0; i < bars.length; i++) {
    ma5.push(i >= 4 ? +(closes.slice(i - 4, i + 1).reduce((a, b) => a + b, 0) / 5).toFixed(2) : undefined);
    ma10.push(i >= 9 ? +(closes.slice(i - 9, i + 1).reduce((a, b) => a + b, 0) / 10).toFixed(2) : undefined);
    ma20.push(i >= 19 ? +(closes.slice(i - 19, i + 1).reduce((a, b) => a + b, 0) / 20).toFixed(2) : undefined);
    ma60.push(i >= 59 ? +(closes.slice(i - 59, i + 1).reduce((a, b) => a + b, 0) / 60).toFixed(2) : undefined);
  }

  // 2. Bollinger Bands (20 periods, k=2)
  const bollMid: (number | undefined)[] = [];
  const bollUpper: (number | undefined)[] = [];
  const bollLower: (number | undefined)[] = [];

  for (let i = 0; i < bars.length; i++) {
    if (i < 19) {
      bollMid.push(undefined);
      bollUpper.push(undefined);
      bollLower.push(undefined);
    } else {
      const slice = closes.slice(i - 19, i + 1);
      const mean = slice.reduce((a, b) => a + b, 0) / 20;
      const variance = slice.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / 20;
      const std = Math.sqrt(variance);

      const mid = +mean.toFixed(2);
      const upper = +(mean + 2 * std).toFixed(2);
      const lower = +(mean - 2 * std).toFixed(2);

      bollMid.push(mid);
      bollUpper.push(upper);
      bollLower.push(lower);
    }
  }

  // 3. MACD: DIF (EMA12 - EMA26), DEA (EMA9 of DIF), MACD
  const ema12 = calculateEMA(closes, 12);
  const ema26 = calculateEMA(closes, 26);
  const difRaw = ema12.map((e12, idx) => e12 - ema26[idx]);
  const deaRaw = calculateEMA(difRaw, 9);
  const macdRaw = difRaw.map((dif, idx) => (dif - deaRaw[idx]) * 2);

  // 4. RSI (6, 12, 24)
  const rsi6 = calculateRSI(closes, 6);
  const rsi12 = calculateRSI(closes, 12);
  const rsi24 = calculateRSI(closes, 24);

  return bars.map((bar, index) => {
    return {
      ...bar,
      ma5: ma5[index],
      ma10: ma10[index],
      ma20: ma20[index],
      ma60: ma60[index],
      bollMid: bollMid[index],
      bollUpper: bollUpper[index],
      bollLower: bollLower[index],
      dif: +difRaw[index].toFixed(3),
      dea: +deaRaw[index].toFixed(3),
      macd: +macdRaw[index].toFixed(3),
      rsi6: rsi6[index],
      rsi12: rsi12[index],
      rsi24: rsi24[index],
    };
  });
}
