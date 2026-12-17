export const BACKTEST_CONFIG = {
  initialCapital: 100000.0,
  commissionRate: 0.0003,
  slippageRate: 0.0005,
  fastPeriod: 5,
  slowPeriod: 20,
  rsiPeriod: 14,
  rsiOversold: 35,
  rsiExit: 68,
  bollPeriod: 20,
  bollStd: 2,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  breakoutPeriod: 20,
  exitPeriod: 10,
  dcaEvery: 5,
  dcaAmount: 1000.0,
};
export const STRATEGY_DEFINITIONS = [
  {
    id: "value_dca",
    title: "定期定额投资",
    badge: "投资纪律",
    category: "分批投入",
    difficulty: "入门级",
    tagline: "每隔固定周期投入相同金额，观察分批建仓的效果",
    principle:
      "初始资金 100,000，每 5 根 K 线投入 1,000（含费用），现金用完后停止。剩余现金计入净值，与同初始资金的一次买入持有比较。",
    suitableMarket: "学习长期投入与现金管理",
    caveat: "持续下跌时仍会亏损；周期以 K 线根数计，不代表自然月。",
    startIndex: 1,
  },
  {
    id: "dual_ma",
    title: "双均线金叉死叉",
    badge: "趋势跟踪",
    category: "均线交叉",
    difficulty: "入门级",
    tagline: "短均线上穿长均线买入，下穿时退出",
    principle:
      "使用 MA5 / MA20；金叉后下一根开盘买入，死叉后下一根开盘卖出。只做多，空仓时保留现金。",
    suitableMarket: "学习趋势跟随",
    caveat: "震荡时容易反复买卖，信号有滞后。",
    startIndex: 21,
  },
  {
    id: "rsi_boll",
    title: "RSI 与布林带反弹",
    badge: "均值回归",
    category: "组合条件",
    difficulty: "基础级",
    tagline: "同时满足 RSI 超卖和触及下轨，才产生买入信号",
    principle:
      "Wilder RSI14 < 35 且收盘价 ≤ 布林下轨（20 根、2 倍总体标准差）时买入；回到中轨或 RSI > 68 时退出。均在下一根开盘成交。",
    suitableMarket: "学习震荡与均值回归",
    caveat: "超卖可能持续，触及下轨不代表已经见底。",
    startIndex: 20,
  },
  {
    id: "macd",
    title: "MACD 趋势交叉",
    badge: "动量趋势",
    category: "指数均线",
    difficulty: "基础级",
    tagline: "DIF 上穿 DEA 买入，下穿时退出",
    principle:
      "DIF = EMA12 − EMA26，DEA = DIF 的 EMA9；金叉买入、死叉卖出，均在下一根开盘执行。",
    suitableMarket: "学习趋势与动量",
    caveat: "横盘时可能连续出现无效交叉。",
    startIndex: 35,
  },
  {
    id: "donchian",
    title: "唐奇安通道突破",
    badge: "价格突破",
    category: "通道交易",
    difficulty: "基础级",
    tagline: "突破此前 20 根最高价买入，跌破此前 10 根最低价退出",
    principle:
      "通道只使用信号 K 线之前的数据。收盘突破前 20 根最高价后买入，跌破前 10 根最低价后退出，下一根开盘成交。",
    suitableMarket: "学习突破与趋势延续",
    caveat: "假突破会造成亏损，不追求每笔交易都盈利。",
    startIndex: 21,
  },
] as const;
export type StrategyId = (typeof STRATEGY_DEFINITIONS)[number]["id"];
export const BACKTEST_WARMUP_BARS = Math.max(
  ...STRATEGY_DEFINITIONS.map((d) => d.startIndex),
);
export const getStrategyDefinition = (id: string) =>
  STRATEGY_DEFINITIONS.find((d) => d.id === id);
