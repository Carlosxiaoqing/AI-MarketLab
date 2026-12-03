import { StockSymbol, KlineInterval } from '../types/stock';
import { BACKTEST_CONFIG, BACKTEST_WARMUP_BARS, getStrategyDefinition } from '../data/strategyDefinitions';

const PYTHON_ENGINE = String.raw`# BEGIN BACKTEST
# 与页面共用参数与成交规则；df 来自 SDK，页面图表的数据源可能不同。
required = ["open", "high", "low", "close", "volume"]
if not set(required).issubset(df.columns):
    raise ValueError("行情缺少字段: " + ", ".join(name for name in required if name not in df.columns))
df = df.copy().reset_index()
time_column = next((name for name in ("timestamp", "datetime", "date", "time") if name in df.columns), None)
if time_column:
    df = df.sort_values(time_column, kind="stable").reset_index(drop=True)
dates = [str(value) for value in df[time_column]] if time_column else [str(i) for i in range(len(df))]
if len(set(dates)) != len(dates):
    raise ValueError("行情包含重复时间")
if len(df) < START + 1:
    raise ValueError(f"数据不足：至少需要 {START + 1} 根 K 线，当前 {len(df)} 根")
for name in required:
    df[name] = pd.to_numeric(df[name], errors="raise")
rows = df[required].to_dict("records")
for bar in rows:
    values = [bar[name] for name in required]
    if not all(math.isfinite(value) for value in values):
        raise ValueError("行情包含非有限数值")
    if min(bar["open"], bar["low"], bar["close"]) <= 0 or bar["volume"] < 0:
        raise ValueError("价格或成交量无效")
    if bar["high"] < max(bar["open"], bar["close"]) or bar["low"] > min(bar["open"], bar["close"]):
        raise ValueError("OHLC 关系无效")
closes = [bar["close"] for bar in rows]

def sma(values, index, period):
    return None if index < period - 1 else sum(values[index-period+1:index+1]) / period

def ema(values, period):
    result = []
    alpha = 2 / (period + 1)
    for value in values:
        result.append(alpha * value + (1-alpha) * result[-1] if result else value)
    return result

def wilder_rsi(values, period):
    result = [None] * len(values)
    gain, loss = 0.0, 0.0
    for i in range(1, len(values)):
        delta = values[i] - values[i-1]
        if i <= period:
            gain += max(delta, 0) / period
            loss += max(-delta, 0) / period
        else:
            gain = (gain * (period-1) + max(delta, 0)) / period
            loss = (loss * (period-1) + max(-delta, 0)) / period
        if i >= period:
            result[i] = (50 if gain == 0 else 100) if loss == 0 else 100 - 100 / (1 + gain / loss)
    return result

fast_ema, slow_ema = ema(closes, C["macdFast"]), ema(closes, C["macdSlow"])
dif = [a-b for a, b in zip(fast_ema, slow_ema)]
dea, rsis = ema(dif, C["macdSignal"]), wilder_rsi(closes, C["rsiPeriod"])

def decide(j, holding):
    if STRATEGY == "dual_ma":
        f, s = sma(closes, j, C["fastPeriod"]), sma(closes, j, C["slowPeriod"])
        pf, ps = sma(closes, j-1, C["fastPeriod"]), sma(closes, j-1, C["slowPeriod"])
        if any(value is None for value in (f, s, pf, ps)):
            return None
        if not holding and pf <= ps and f > s:
            return "BUY"
        if holding and pf >= ps and f < s:
            return "SELL"
    elif STRATEGY == "rsi_boll":
        mid, value = sma(closes, j, C["bollPeriod"]), rsis[j]
        if mid is None or value is None:
            return None
        variance = sum((p-mid)**2 for p in closes[j-C["bollPeriod"]+1:j+1]) / C["bollPeriod"]
        if not holding and value < C["rsiOversold"] and closes[j] <= mid-C["bollStd"]*math.sqrt(variance):
            return "BUY"
        if holding and (closes[j] >= mid or value > C["rsiExit"]):
            return "SELL"
    elif STRATEGY == "macd":
        if not holding and dif[j-1] <= dea[j-1] and dif[j] > dea[j]:
            return "BUY"
        if holding and dif[j-1] >= dea[j-1] and dif[j] < dea[j]:
            return "SELL"
    elif STRATEGY == "donchian":
        if j < C["breakoutPeriod"]:
            return None
        upper = max(bar["high"] for bar in rows[j-C["breakoutPeriod"]:j])
        lower = min(bar["low"] for bar in rows[j-C["exitPeriod"]:j])
        if not holding and closes[j] > upper:
            return "BUY"
        if holding and closes[j] < lower:
            return "SELL"
    return None

cash, shares, entry_cost = C["initialCapital"], 0.0, 0.0
benchmark_shares, benchmark_cash = 0.0, C["initialCapital"]
peak, max_drawdown = 1.0, 0.0
strategy_curve, benchmark_curve = [1.0], [1.0]
trade_rows, closed_pnls = [], []
for i in range(START, len(rows)):
    bar, j = rows[i], i-1
    tradable = bar["volume"] > 0
    if benchmark_shares == 0 and tradable:
        benchmark_shares = C["initialCapital"] / (bar["open"] * (1+C["slippageRate"]) * (1+C["commissionRate"]))
        benchmark_cash = 0.0
    if STRATEGY == "value_dca":
        action = "BUY" if (i-START) % C["dcaEvery"] == 0 and cash > 1e-8 else None
    else:
        action = decide(j, shares > 0)
    if tradable and action == "BUY" and cash > 1e-8:
        budget = min(C["dcaAmount"], cash) if STRATEGY == "value_dca" else cash
        price = bar["open"] * (1+C["slippageRate"])
        quantity = budget / (price * (1+C["commissionRate"]))
        fee = quantity * price * C["commissionRate"]
        cash, shares, entry_cost = max(0, cash-budget), shares+quantity, entry_cost+budget
        trade_rows.append({"date": dates[i], "signalDate": dates[j], "type": "BUY", "price": price, "quantity": quantity, "fee": fee})
    elif tradable and action == "SELL" and shares > 0:
        price = bar["open"] * (1-C["slippageRate"])
        fee = shares * price * C["commissionRate"]
        proceeds = shares * price-fee
        pnl = proceeds-entry_cost
        closed_pnls.append(pnl)
        trade_rows.append({"date": dates[i], "signalDate": dates[j], "type": "SELL", "price": price, "quantity": shares, "fee": fee, "returnPct": pnl/entry_cost*100})
        cash, shares, entry_cost = cash+proceeds, 0.0, 0.0
    nav = (cash+shares*bar["close"]) / C["initialCapital"]
    strategy_curve.append(nav)
    benchmark_curve.append((benchmark_cash+benchmark_shares*bar["close"]) / C["initialCapital"])
    peak = max(peak, nav)
    max_drawdown = min(max_drawdown, (nav/peak-1)*100)

gains = sum(max(pnl, 0) for pnl in closed_pnls)
losses = sum(max(-pnl, 0) for pnl in closed_pnls)
summary = {
    "strategyReturnPct": (strategy_curve[-1]-1)*100,
    "benchmarkReturnPct": (benchmark_curve[-1]-1)*100,
    "excessReturnPct": (strategy_curve[-1]-benchmark_curve[-1])*100,
    "winRate": sum(pnl > 0 for pnl in closed_pnls)/len(closed_pnls)*100 if closed_pnls else None,
    "totalTrades": len(closed_pnls), "totalOrders": len(trade_rows),
    "profitFactor": gains/losses if losses > 0 else None,
    "maxDrawdownPct": max_drawdown, "cash": cash, "holdingValue": shares*closes[-1],
}
df = df.iloc[START-1:].copy()
df["strategy_nav"], df["buy_hold_nav"] = strategy_curve, benchmark_curve
trades_df = pd.DataFrame(trade_rows)
print("策略:", STRATEGY, "周期:", PERIOD, "样本:", len(rows))
print("收盘信号、次根开盘执行；单边手续费 0.03%，单边滑点 0.05%；零成交量不成交。")
print("初始资金均为 100,000；剩余现金计入净值，现金无利息；期末持仓不强制卖出。")
print("各策略统一预热", START, "根后开始统计。行情使用前复权（比例）价格；成交价和份额为复权口径。")
print("用于教学比较，不单独模拟分红入账、送股或拆股后的真实股数。")
print("按可分份额计算，未模拟涨跌停、整手及各市场交割约束。")
print("独立查询 SDK 数据；数据源、复权和采样时间不同，结果可能与页面不同。")
print(json.dumps(summary, ensure_ascii=False, allow_nan=False))
print("已平仓交易:", summary["totalTrades"], "胜率:", "暂无" if summary["winRate"] is None else round(summary["winRate"], 2))
print("盈利因子:", "暂无（无亏损交易或尚未平仓）" if summary["profitFactor"] is None else round(summary["profitFactor"], 2))
print(df.tail(10).to_string(index=False))
print(trades_df.tail(10).to_string(index=False) if trade_rows else "暂无交易")
`;

export function generateStrategyPython(id: string, stock: StockSymbol, interval: KlineInterval = '1d', count = 90): string {
  const definition = getStrategyDefinition(id);
  if (!definition) throw new Error('未找到策略');
  const period = ({ timeline: '1m', '120m': '60m', '1mo': '1M', '1q': '1Q', '1y': '1Y' } as Record<string, string>)[interval] || interval;
  return [
    '# 规则和参数与页面一致；通过 SDK 独立获取数据。',
    'import os', 'import math', 'import json', 'import pandas as pd', 'from quantdash import QuantDash', '',
    'api_key = os.getenv("QUANTDASH_API_KEY")',
    'if not api_key:', '    raise RuntimeError("请先在页面填写行情 API 密钥")',
    'qd = QuantDash(api_key=api_key)',
    'symbol = ' + JSON.stringify(stock.market === 'US' && !stock.symbol.endsWith('.US') ? stock.symbol + '.US' : stock.symbol),
    'PERIOD = ' + JSON.stringify(period),
    'STRATEGY = ' + JSON.stringify(id),
    'C = ' + JSON.stringify(BACKTEST_CONFIG),
    'START = ' + BACKTEST_WARMUP_BARS,
    '# 前复权（比例）用于教学回测；查询失败时保留错误，不自动改用不复权行情。',
    'df = qd.klines.get(symbol, period=PERIOD, count=' + Math.min(10000, Math.max(BACKTEST_WARMUP_BARS + 1, count || 90) * (interval === '120m' ? 2 : 1)) + ', adjust="forward", to_dataframe=True)',
    ...(interval === '120m' ? [
      "# 按市场日期将实际 60 分钟线每两根合成，末组可能未完成。",
      "_day = df['trade_date']",
      "_pair = df.groupby(_day).cumcount() // 2",
      "_agg = {'timestamp':'first','trade_date':'first','trade_time':'first','open':'first','high':'max','low':'min','close':'last','volume':'sum','amount':'sum'}",
      "df = df.groupby([_day,_pair],sort=False).agg(_agg).reset_index(drop=True)",
    ] : []),
    '', PYTHON_ENGINE,
  ].join('\n');
}

export function generateOrderBookPython(stock: StockSymbol): string {
  return [
    '# 五档盘口快照查询；单次快照不计算历史收益或胜率。',
    'import os', 'from pprint import pprint', 'from quantdash import QuantDash',
    'api_key = os.getenv("QUANTDASH_API_KEY")',
    'if not api_key:', '    raise RuntimeError("请先在页面填写行情 API 密钥")',
    'qd = QuantDash(api_key=api_key)', 'symbol = ' + JSON.stringify(stock.market === 'US' && !stock.symbol.endsWith('.US') ? stock.symbol + '.US' : stock.symbol),
    'depth = qd.depth.get(symbol)', 'print("标的:", symbol)', 'pprint(depth)',
  ].join('\n');
}
