export const migrations = [
  [
    "cn",
    "A 股日线",
    "stock_zh_a_hist",
    "history",
    "600519.SH",
    "600519",
    "Asia/Shanghai",
  ],
  [
    "minute",
    "A 股 5 分钟",
    "stock_zh_a_hist_min_em",
    "stock_zh_a_hist_min_em",
    "600519.SH",
    "600519",
    "Asia/Shanghai",
  ],
  [
    "etf",
    "沪深 ETF",
    "fund_etf_hist_em",
    "fund_etf_hist_em",
    "510300.SH",
    "510300",
    "Asia/Shanghai",
  ],
  [
    "hk",
    "港股日线",
    "stock_hk_hist",
    "stock_hk_hist",
    "00700.HK",
    "00700",
    "Asia/Hong_Kong",
  ],
  [
    "us",
    "美股日线",
    "stock_us_hist",
    "stock_us_hist",
    "AAPL.US",
    "105.AAPL",
    "America/New_York",
  ],
];
export const repo =
  "https://github.com/quantdash-net/quantdash-akshare-adapter";
export function adapterCode(entry: string[], adjust: string) {
  const [id, , old, method, full, original, zone] = entry;
  const minute = id === "minute";
  const prelude = `from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
end = datetime.now(ZoneInfo("${zone}")).date() - timedelta(days=1)
start = end - timedelta(days=${minute ? 5 : 45})
`;
  const period = minute ? ', period="5"' : "";
  const adj = adjust === "forward" ? "qfq" : adjust === "backward" ? "hfq" : "";
  const fmt = minute ? "%Y-%m-%d" : "%Y%m%d";
  return [
    prelude +
      `import akshare as ak
df = ak.${old}(symbol="${original}"${period},
    start_date=start.strftime("${fmt}")${minute ? ' + " 09:30:00"' : ""},
    end_date=end.strftime("${fmt}")${minute ? ' + " 15:00:00"' : ""}, adjust="${adj}")
print(df.tail())`,
    prelude +
      `import quantdash_akshare as q
df = q.${method}(symbol="${full.split(".")[0]}"${period},
    start_date=start.isoformat(), end_date=end.isoformat(), adjust="${adj}")
print(df.tail(), df.attrs)`,
  ];
}

export const indicators = {
  MACD: [
    "趋势 · 12 / 26 / 9",
    "DIF 为两条指数均线之差，柱值取差值的两倍。",
    `df["DIF"] = c.ewm(span=12,adjust=False).mean() - c.ewm(span=26,adjust=False).mean()
df["DEA"] = df.DIF.ewm(span=9,adjust=False).mean()
df["MACD"] = 2*(df.DIF-df.DEA)`,
  ],
  KDJ: [
    "随机指标 · 9 / 3 / 3",
    "K、D 初值为 50，平盘窗口的 RSV 取 50。",
    `lo,hi = df.low.rolling(9).min(),df.high.rolling(9).max()
rsv = (100*(c-lo)/(hi-lo).replace(0,np.nan)).mask(hi==lo,50)
k = d = 50.
values = []
for v in rsv:
    if pd.isna(v):
        values.append((np.nan,)*3)
        continue
    k = (2*k+v)/3
    d = (2*d+k)/3
    values.append((k,d,3*k-2*d))
df[["K","D","J"]] = values`,
  ],
  RSI: [
    "动量 · 14",
    "14 期简单移动平均，连续平盘取中性值 50。",
    `delta = c.diff()
gain = delta.clip(lower=0).rolling(14).mean()
total = delta.abs().rolling(14).mean()
df["RSI"] = (100*gain/total.replace(0,np.nan)).mask(total==0,50)`,
  ],
  BOLL: [
    "波动区间 · 20 / 2",
    "上下轨使用 20 期总体标准差的两倍。",
    `mid = c.rolling(20).mean()
band = 2*c.rolling(20).std(ddof=0)
df["上轨"],df["中轨"],df["下轨"] = mid+band,mid,mid-band`,
  ],
  ATR: [
    "真实波幅 · 14",
    "取日内振幅、与前收差值的最大值，再计算 14 期简单均值。",
    `tr = pd.concat([df.high-df.low,(df.high-c.shift()).abs(),(df.low-c.shift()).abs()],axis=1).max(axis=1)
df["ATR"] = tr.rolling(14).mean()`,
  ],
};
export const studies = {
  crossover: [
    "均线交叉",
    "收盘后，5 期均线是否刚刚穿过 20 期均线？",
    `fast,slow = c.rolling(5).mean(),c.rolling(20).mean()
df["MA5"],df["MA20"] = fast,slow
df["交叉"] = np.select([(fast>slow)&(fast.shift()<=slow.shift()),(fast<slow)&(fast.shift()>=slow.shift())],["上穿","下穿"],default="—")
print(df.loc[df["交叉"]!="—", ["北京时间","交叉"]])`,
  ],
  risk: [
    "最大回撤",
    "从前期高点到低点，区间最大跌幅有多大？",
    `df["回撤%"] = 100*(c/c.cummax()-1)
print("最大回撤 (%)", round(df["回撤%"].min(),2))`,
  ],
  surge: [
    "放量观察",
    "当前成交量相当于此前五期均量的多少倍？",
    `df["量比"] = df.volume/df.volume.shift().rolling(5).mean().replace(0,np.nan)
print(df.loc[df["量比"]>=1.5, ["北京时间","量比"]])`,
  ],
};
export type Bar = {
  timestamp: number;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  amount?: number;
};
export function decodeBars(data: any): Bar[] {
  const keys = [
    "timestamp",
    "open",
    "close",
    "high",
    "low",
    "volume",
    ...(data?.amount ? ["amount"] : []),
  ];
  if (
    !Array.isArray(data?.timestamp) ||
    !data.timestamp.length ||
    data.timestamp.length > 500 ||
    keys.some(
      (k) =>
        !Array.isArray(data[k]) ||
        data[k].length !== data.timestamp.length ||
        !data[k].every(Number.isFinite),
    ) ||
    new Set(data.timestamp).size !== data.timestamp.length
  )
    throw Error("行情为空或字段不完整");
  return data.timestamp
    .map((_: number, i: number) =>
      Object.fromEntries(keys.map((k) => [k, data[k][i]])),
    )
    .sort((a: Bar, b: Bar) => a.timestamp - b.timestamp);
}
export function pythonFrame(rows: Bar[], label: string) {
  return `import pandas as pd
import numpy as np
import json
print(${JSON.stringify(label)})
df = pd.DataFrame(json.loads(${JSON.stringify(JSON.stringify(rows))}))
df.insert(0, "北京时间", pd.to_datetime(df.timestamp,unit="ms",utc=True).dt.tz_convert("Asia/Shanghai").dt.strftime("%Y-%m-%d %H:%M:%S"))
c = df.close
`;
}
export function mapping(entry: string[], live: boolean) {
  const minute = entry[0] === "minute";
  return `t = pd.to_datetime(df.timestamp,unit="ms",utc=True).dt.tz_convert("${entry[6]}")
df = df.drop(columns=["北京时间","timestamp"])
df.insert(0,"股票代码","${live ? entry[4].split(".")[0] : "DEMO"}")
df.insert(0,"${minute ? "时间" : "日期"}",t.dt.${minute ? "tz_localize(None)" : "date"})
df = df.rename(columns={"open":"开盘","high":"最高","low":"最低","close":"收盘","volume":"成交量","amount":"成交额"})`;
}
