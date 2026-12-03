import { CodeTab, KlineInterval } from '../types/stock';
import { generateBrowserSnippet, generateBrowserSnapshotSnippet } from './browserSnippetService';
import { apiPeriod } from './authenticatedMarketService';
import { WEB_PREVIEW } from '../utils/deployment';
export interface CodeSnippetOptions { symbol: string; stockName: string; interval: KlineInterval; apiKey?: string; tab: CodeTab }
export function generateSnippet({ symbol, stockName, interval, tab }: CodeSnippetOptions): string {
  if (tab === 'snapshot') return generateBrowserSnapshotSnippet(false, { symbol, stockName, interval });
  if (tab === 'pandas_excel') return WEB_PREVIEW
    ? generateBrowserSnapshotSnippet(true, { symbol, stockName, interval })
    : generateBrowserSnippet(true, { symbol, stockName, interval });
  if (tab === 'sdk') return generateBrowserSnippet(false, { symbol, stockName, interval });
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(symbol)) return 'raise ValueError("股票代码格式错误")\n';
  symbol = symbol.toUpperCase();
  if (/[A-Z]/.test(symbol) && !/\.(SH|SS|SZ|BJ|HK|US)$/.test(symbol)) symbol += '.US';
  return `# 使用自己的行情密钥通过 QuantDash API 独立查询；请求范围由当前套餐和代码决定。
import os
import requests
import pandas as pd

api_key = os.getenv("QUANTDASH_API_KEY")
if not api_key:
    raise RuntimeError("请先在页面设置有效的 QuantDash 行情 API Key")
endpoint = os.environ["QUANTDASH_API_BASE_URL"] + "/v1/klines${interval === 'timeline' ? '/intraday' : ''}"
params = {"symbol": ${JSON.stringify(symbol)}, "period": ${JSON.stringify(apiPeriod(interval))}, "count": ${interval === '120m' ? 1000 : 240}${interval === 'timeline' ? '' : ', "adjust": "none"'}}
response = requests.get(endpoint, headers={"X-API-Key": api_key}, params=params, timeout=20)
response.raise_for_status()
_data = response.json().get('data', {})
df = pd.DataFrame(_data)
${interval === '120m' ? `# 将同一市场日期的相邻两根实际 60 分钟线合成；末组可能未完成。
_day = pd.to_datetime(df['timestamp'], unit='ms', utc=True).dt.tz_convert(${JSON.stringify(symbol.endsWith('.US') ? 'America/New_York' : symbol.endsWith('.HK') ? 'Asia/Hong_Kong' : 'Asia/Shanghai')}).dt.strftime('%Y-%m-%d')
_pair = df.groupby(_day).cumcount() // 2
_agg = {'timestamp':'first','open':'first','high':'max','low':'min','close':'last','volume':'sum'}
if 'amount' in df.columns:
    _agg['amount'] = 'sum'
df = df.groupby([_day,_pair], sort=False).agg(_agg).reset_index(drop=True)
` : ''}print("MarketLab Requests 查询完成；记录数：", len(df))
print(df.tail(10))
`;
}
