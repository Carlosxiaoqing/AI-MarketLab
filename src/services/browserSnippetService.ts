import type { KlineInterval } from '../types/stock';
import { apiPeriod } from './authenticatedMarketService';

export interface BrowserSnippetOptions { symbol: string; stockName: string; interval: KlineInterval }
export function generateBrowserSnapshotSnippet(excel = false, options: BrowserSnippetOptions = { symbol: '600519.SH', stockName: '贵州茅台', interval: '1d' }): string {
  const symbol = options.symbol.toUpperCase();
  if (!/^[A-Z0-9._-]{1,40}$/.test(symbol)) return 'raise ValueError("股票代码格式错误")\n';
  const name = options.stockName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 60);
  const sample = `# 使用上方图表已加载的数据练习，不会发起新的行情查询。
import pandas as pd
from datetime import datetime

if not candles:
    raise RuntimeError("图表还没有行情数据。请先设置行情 Key，选择 A 股日K并等待加载完成。")

df = pd.DataFrame(candles)
if "close" not in df.columns and "price" in df.columns:
    # 分时数据只有成交价，不伪造开盘价、最高价或最低价。
    df["close"] = df["price"]
if "close" not in df.columns:
    raise RuntimeError("图表数据中没有可分析的收盘价，请返回图表重新加载。")
df["MA5"] = df["close"].rolling(5).mean()
df["MA20"] = df["close"].rolling(20).mean()
print("图表数据练习完成：", ${JSON.stringify(name)}, "(${JSON.stringify(symbol)})")
print("周期：", market_context.get("interval", "未知"), "；数据条数：", len(df))
print("数据时间：", df.iloc[0].get("date", "未知"), "至", df.iloc[-1].get("date", "未知"))
print(df[[column for column in ["date", "time", "close", "MA5", "MA20"] if column in df.columns]].tail(10))
`;
  if (!excel) return sample;
  return sample + `
\n# 导出上方图表已加载的数据，不进行新的行情查询。
_filename = ${JSON.stringify(name + '_' + symbol + '_' + options.interval + '_')} + datetime.now().strftime('%Y%m%d_%H%M%S') + '.xlsx'
_metadata = [
    ("股票", ${JSON.stringify(name + ' (' + symbol + ')')}),
    ("周期", market_context.get("interval", ${JSON.stringify(options.interval)})),
    ("数据来源", market_context.get("source", "页面图表快照")),
    ("数据时间范围", str(df.iloc[0].get("date", "")) + " 至 " + str(df.iloc[-1].get("date", ""))),
    ("价格口径", market_context.get("priceBasis", "以图表说明为准")),
    ("成交量单位", market_context.get("volumeUnit", "见源数据")),
    ("说明", "仅包含当前图表中已加载的数据，不代表全部历史数据。"),
]
with pd.ExcelWriter(_filename, engine="openpyxl") as _writer:
    df.to_excel(_writer, sheet_name="图表行情", index=False)
    pd.DataFrame(_metadata, columns=["项目", "内容"]).to_excel(_writer, sheet_name="数据说明", index=False)
print("Excel 已生成，请点击下方下载链接：", _filename)
`;
}

export function generateBrowserSnippet(excel = false, options: BrowserSnippetOptions = { symbol: '600519.SH', stockName: '贵州茅台', interval: '1d' }): string {
  const symbol = options.symbol.toUpperCase();
  if (!/^[A-Z0-9._-]{1,40}$/.test(symbol)) return 'raise ValueError("股票代码格式错误")\n';
  const apiSymbol = /[A-Z]/.test(symbol) && !/\.(SH|SS|SZ|BJ|HK|US)$/.test(symbol) ? symbol + '.US' : symbol.replace(/\.SS$/, '.SH');
  const name = options.stockName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0,60);
  const timezone = apiSymbol.endsWith('.US') ? 'America/New_York' : apiSymbol.endsWith('.HK') ? 'Asia/Hong_Kong' : 'Asia/Shanghai';
  return `# 使用 QuantDash 官方 Python SDK 独立查询行情，不读取上方图表数据。
import os
import pandas as pd
from datetime import datetime, timezone
from quantdash import QuantDash

api_key = os.getenv("QUANTDASH_API_KEY")
if not api_key:
    raise RuntimeError("请先在页面设置有效的 QuantDash 行情 API Key")
qd = QuantDash(api_key=api_key)
_symbol = ${JSON.stringify(apiSymbol)}
_period = ${JSON.stringify(apiPeriod(options.interval))}
# API 行情时间戳为毫秒；成交量保留接口单位，不做手/股猜测转换。
_data = ${options.interval === 'timeline' ? 'qd.klines.intraday(_symbol, period=_period, count=1000, to_dataframe=False)' : 'qd.klines.get(_symbol, period=_period, count=' + (options.interval === '120m' ? '1000' : '240') + ', adjust="none", to_dataframe=False)'}
df = pd.DataFrame(_data).sort_values('timestamp').reset_index(drop=True)
if df.empty:
    raise RuntimeError("接口查询成功，但当前股票与周期没有返回行情记录，请检查查询范围和权限。")
_market_timezone = ${JSON.stringify(timezone)}
df['trade_time'] = pd.to_datetime(df['timestamp'], unit='ms', utc=True).dt.tz_convert(_market_timezone).dt.strftime('%Y-%m-%d %H:%M:%S')
${options.interval === '120m' ? `# API 无原生 120 分钟线：按市场日期，将相邻两根实际 60 分钟线合成；末组可能未完成。
_day = df['trade_time'].str[:10]
_pair = df.groupby(_day).cumcount() // 2
_agg = {'timestamp':'first', 'open':'first', 'high':'max', 'low':'min', 'close':'last', 'volume':'sum'}
if 'amount' in df.columns:
    _agg['amount'] = 'sum'
df = df.groupby([_day, _pair], sort=False).agg(_agg).reset_index(drop=True)
df['trade_time'] = pd.to_datetime(df['timestamp'], unit='ms', utc=True).dt.tz_convert(_market_timezone).dt.strftime('%Y-%m-%d %H:%M:%S')
` : ''}df['MA5'] = df['close'].rolling(5).mean()
df['MA20'] = df['close'].rolling(20).mean()
print("QuantDash API 查询完成：", _symbol, "；周期：", ${JSON.stringify(options.interval)}, "；记录数：", len(df))
print("行情时间范围：", df['trade_time'].iloc[0], "至", df['trade_time'].iloc[-1])
print(df[['trade_time', 'close', 'MA5', 'MA20']].tail(10))
` + (excel ? `
# 下载包含本次独立 API 查询的行情，以及单独的数据说明工作表。
_queried_at = datetime.now(timezone.utc).isoformat()
_filename = ${JSON.stringify(name + '_' + apiSymbol + '_' + options.interval + '_')} + datetime.now().strftime('%Y%m%d_%H%M%S') + '.xlsx'
_metadata = [
    ("股票代码", _symbol), ("股票名称", ${JSON.stringify(name)}),
    ("周期", ${JSON.stringify(options.interval)}), ("API 周期", _period),
    ("行情来源", "MarketLab SDK / 行情 API"),
    ("数据状态", "本次独立 API 查询；实际时效以接口行情时间为准"),
    ("价格口径", ${JSON.stringify(options.interval === 'timeline' ? '当日分钟 K 线' : '不复权')}),
    ("市场时区", _market_timezone), ("成交量单位", "保留 API 源单位"),
    ("行情时间范围", str(df['trade_time'].iloc[0]) + " 至 " + str(df['trade_time'].iloc[-1])),
    ("查询完成时间（UTC）", _queried_at), ("导出行数", str(len(df))),
    ("范围说明", "仅包含本次接口查询返回的数据，不代表全部历史数据；不读取页面图表。"),
    ("周期说明", ${JSON.stringify(options.interval === '120m' ? '60分钟线每2根合成，末组可能未完成。' : '当前周期最新一根可能尚未结束。')}),
    ("均线说明", "按当前周期的 5 / 20 根价格记录计算，不一定是自然日。"),
    ("成交额字段", "接口已提供" if 'amount' in df.columns else "接口未提供"),
]
_metadata = [(str(k), "'" + str(v) if str(v).startswith(("=", "+", "-", "@")) else str(v)) for k, v in _metadata]
with pd.ExcelWriter(_filename, engine="openpyxl") as _writer:
    df.to_excel(_writer, sheet_name="行情数据", index=False)
    pd.DataFrame(_metadata, columns=["项目", "内容"]).to_excel(_writer, sheet_name="数据说明", index=False)
print("Excel 已生成，请点击下方下载链接。")
` : '\n# 可以继续编辑，计算指标或分析本次查询的数据。\n');
}
