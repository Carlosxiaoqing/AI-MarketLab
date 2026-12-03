import { KlineBar, StockSymbol } from '../types/stock';
import { BACKTEST_CONFIG as C, BACKTEST_WARMUP_BARS, getStrategyDefinition, StrategyId } from '../data/strategyDefinitions';

export interface TradeSignal {
  date: string; signalDate: string; type: 'BUY' | 'SELL'; price: number;
  quantity: number; fee: number; reason: string; returnPct?: number;
}
export interface BacktestResult {
  strategyId: string; strategyName: string; stockName: string; symbol: string;
  status: 'ready' | 'insufficient' | 'invalid'; message: string;
  dataMode: 'market' | 'simulation' | 'mixed' | 'unknown';
  dates: string[]; strategyCurve: number[]; benchmarkCurve: number[];
  summary: {
    strategyReturnPct: number; benchmarkReturnPct: number; excessReturnPct: number;
    winRate: number | null; maxDrawdownPct: number; totalTrades: number; totalOrders: number;
    profitFactor: number | null; cash: number; holdingValue: number;
  } | null;
  trades: TradeSignal[]; logs: string[];
}
export const DATA_MODE_LABELS = {
  market: '真实行情', simulation: '演示数据（非真实行情）', mixed: '包含演示数据', unknown: '数据来源未确认',
};
function sma(values: number[], index: number, period: number): number | null {
  return index < period - 1 ? null : values.slice(index - period + 1, index + 1).reduce((a, b) => a + b, 0) / period;
}
function ema(values: number[], period: number): number[] {
  const result: number[] = [], alpha = 2 / (period + 1);
  values.forEach((value, i) => result.push(i ? alpha * value + (1 - alpha) * result[i - 1] : value));
  return result;
}
function rsi(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = values.map(() => null);
  let gain = 0, loss = 0;
  for (let i = 1; i < values.length; i++) {
    const delta = values[i] - values[i - 1];
    if (i <= period) {
      gain += Math.max(delta, 0) / period; loss += Math.max(-delta, 0) / period;
    } else {
      gain = (gain * (period - 1) + Math.max(delta, 0)) / period;
      loss = (loss * (period - 1) + Math.max(-delta, 0)) / period;
    }
    if (i >= period) result[i] = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  }
  return result;
}
// Decide using completed bar j; execute exclusively at j + 1 open.
function signalFunction(id: StrategyId, bars: KlineBar[]) {
  const close = bars.map((bar) => bar.close);
  const fast = ema(close, C.macdFast), slow = ema(close, C.macdSlow);
  const dif = fast.map((value, i) => value - slow[i]), dea = ema(dif, C.macdSignal), rsis = rsi(close, C.rsiPeriod);
  return (j: number, holding: boolean): 'BUY' | 'SELL' | null => {
    if (id === 'dual_ma') {
      const f = sma(close, j, C.fastPeriod), s = sma(close, j, C.slowPeriod);
      const pf = sma(close, j - 1, C.fastPeriod), ps = sma(close, j - 1, C.slowPeriod);
      if (f === null || s === null || pf === null || ps === null) return null;
      if (!holding && pf <= ps && f > s) return 'BUY';
      if (holding && pf >= ps && f < s) return 'SELL';
    } else if (id === 'rsi_boll') {
      const mid = sma(close, j, C.bollPeriod), value = rsis[j];
      if (mid === null || value === null) return null;
      const variance = close.slice(j - C.bollPeriod + 1, j + 1).reduce((sum, p) => sum + (p - mid) ** 2, 0) / C.bollPeriod;
      if (!holding && value < C.rsiOversold && close[j] <= mid - C.bollStd * Math.sqrt(variance)) return 'BUY';
      if (holding && (close[j] >= mid || value > C.rsiExit)) return 'SELL';
    } else if (id === 'macd') {
      if (!holding && dif[j - 1] <= dea[j - 1] && dif[j] > dea[j]) return 'BUY';
      if (holding && dif[j - 1] >= dea[j - 1] && dif[j] < dea[j]) return 'SELL';
    } else if (id === 'donchian') {
      if (j < C.breakoutPeriod) return null;
      const upper = Math.max(...bars.slice(j - C.breakoutPeriod, j).map((bar) => bar.high));
      const lower = Math.min(...bars.slice(j - C.exitPeriod, j).map((bar) => bar.low));
      if (!holding && close[j] > upper) return 'BUY';
      if (holding && close[j] < lower) return 'SELL';
    }
    return null;
  };
}
export function executeBacktestStrategy(strategyId: string, bars: KlineBar[], stock: StockSymbol): BacktestResult {
  const definition = getStrategyDefinition(strategyId);
  const origins = new Set(bars.map((bar) => bar.dataOrigin || 'unknown'));
  const dataMode: BacktestResult['dataMode'] = origins.has('simulation')
    ? (origins.size > 1 ? 'mixed' : 'simulation')
    : origins.size === 1 && origins.has('market') ? 'market' : 'unknown';
  const result: BacktestResult = {
    strategyId, strategyName: definition?.title || strategyId, stockName: stock.name, symbol: stock.symbol,
    status: 'insufficient', message: '', dataMode, dates: [], strategyCurve: [], benchmarkCurve: [], summary: null, trades: [], logs: [],
  };
  const fail = (status: 'insufficient' | 'invalid', message: string): BacktestResult => ({ ...result, status, message, logs: [message] });
  if (!definition) return fail('invalid', '未找到该策略。');
  if (bars.length < BACKTEST_WARMUP_BARS + 1) return fail('insufficient', `数据不足：至少需要 ${BACKTEST_WARMUP_BARS + 1} 根 K 线，当前 ${bars.length} 根。各策略统一预热 ${BACKTEST_WARMUP_BARS} 根后开始统计。`);
  if (bars.some((b, i) => !b.date || (i > 0 && b.date <= bars[i - 1].date)
    || ![b.open, b.high, b.low, b.close, b.volume].every(Number.isFinite)
    || Math.min(b.open, b.low, b.close) <= 0 || b.volume < 0
    || b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close))) {
    return fail('invalid', '行情数据无效：请检查时间顺序、重复日期、价格或成交量。');
  }
  const start = BACKTEST_WARMUP_BARS, decide = signalFunction(definition.id, bars);
  let cash = C.initialCapital, shares = 0, entryCost = 0, benchmarkShares = 0, benchmarkCash = C.initialCapital;
  let peak = 1, maxDrawdown = 0;
  const closedPnls: number[] = [];
  result.status = 'ready';
  result.dates.push(bars[start - 1].date); result.strategyCurve.push(1); result.benchmarkCurve.push(1);
  for (let i = start; i < bars.length; i++) {
    const bar = bars[i], j = i - 1, tradable = bar.volume > 0;
    // Zero-volume bars do not fill; skipped signals expire.
    if (!benchmarkShares && tradable) {
      benchmarkShares = C.initialCapital / (bar.open * (1 + C.slippageRate) * (1 + C.commissionRate));
      benchmarkCash = 0;
    }
    const action = definition.id === 'value_dca'
      ? ((i - start) % C.dcaEvery === 0 && cash > 1e-8 ? 'BUY' : null) : decide(j, shares > 0);
    if (tradable && action === 'BUY' && cash > 1e-8) {
      const budget = definition.id === 'value_dca' ? Math.min(C.dcaAmount, cash) : cash;
      const price = bar.open * (1 + C.slippageRate), quantity = budget / (price * (1 + C.commissionRate));
      const fee = quantity * price * C.commissionRate;
      cash = Math.max(0, cash - budget); shares += quantity; entryCost += budget;
      result.trades.push({ date: bar.date, signalDate: bars[j].date, type: 'BUY', price, quantity, fee,
        reason: definition.id === 'value_dca' ? `定期投入 ${budget.toFixed(2)}（含费用）` : `${bars[j].date} 收盘产生买入信号，次根开盘执行` });
    } else if (tradable && action === 'SELL' && shares > 0) {
      const price = bar.open * (1 - C.slippageRate), fee = shares * price * C.commissionRate;
      const proceeds = shares * price - fee, pnl = proceeds - entryCost;
      closedPnls.push(pnl);
      result.trades.push({ date: bar.date, signalDate: bars[j].date, type: 'SELL', price, quantity: shares, fee,
        reason: `${bars[j].date} 收盘产生退出信号，次根开盘执行`, returnPct: pnl / entryCost * 100 });
      cash += proceeds; shares = 0; entryCost = 0;
    }
    const nav = (cash + shares * bar.close) / C.initialCapital;
    result.dates.push(bar.date); result.strategyCurve.push(nav);
    result.benchmarkCurve.push((benchmarkCash + benchmarkShares * bar.close) / C.initialCapital);
    peak = Math.max(peak, nav); maxDrawdown = Math.min(maxDrawdown, (nav / peak - 1) * 100);
  }
  const strategyReturnPct = (result.strategyCurve.at(-1)! - 1) * 100;
  const benchmarkReturnPct = (result.benchmarkCurve.at(-1)! - 1) * 100;
  const gains = closedPnls.reduce((sum, pnl) => sum + Math.max(0, pnl), 0);
  const losses = closedPnls.reduce((sum, pnl) => sum + Math.max(0, -pnl), 0);
  result.summary = {
    strategyReturnPct, benchmarkReturnPct, excessReturnPct: strategyReturnPct - benchmarkReturnPct,
    winRate: closedPnls.length ? closedPnls.filter((pnl) => pnl > 0).length / closedPnls.length * 100 : null,
    totalTrades: closedPnls.length, totalOrders: result.trades.length, profitFactor: losses > 0 ? gains / losses : null,
    maxDrawdownPct: maxDrawdown, cash, holdingValue: shares * bars.at(-1)!.close,
  };
  result.logs = [
    `${stock.name} · ${definition.title} · ${DATA_MODE_LABELS[dataMode]}`,
    `样本 ${bars.length} 根；统计区间 ${result.dates[0]} 至 ${result.dates.at(-1)}；预热 ${start} 根。`,
    dataMode === 'simulation' ? '教学数据仅用于演示策略规则；所有策略使用相同统计区间。' : '收益按输入价格计算；不复权数据未处理分红送转，跨除权日期的结果可能失真。',
    '收盘信号在次根开盘执行；单边手续费 0.03%，单边滑点 0.05%；零成交量不成交。',
    '策略与持有基准均以 100,000 起步，现金无利息；按可分份额计算，未模拟涨跌停、整手及各市场交割约束。',
    '期末持仓按收盘估值，不强制卖出；胜率仅统计已平仓交易，盈利因子仅在存在亏损交易时计算。',
  ];
  return result;
}
