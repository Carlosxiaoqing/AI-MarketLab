/** Both the market API and push providers are untrusted network responses.
 * Limit bytes on the decoded stream too. Content-Length may be absent or wrong. */
export async function readProviderJson(res: Response, bytes: number) {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes -= value.byteLength;
      if (bytes < 0) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// Use the same index codes, prices and turnover units as market-report.
// Only a site credential approved for publishing the digest belongs here.
const indices = [
  ['000001.SH', '上证指数'],
  ['399001.SZ', '深证成指'],
  ['399006.SZ', '创业板指'],
] as const;
const zone = 8 * 3600 * 1000;
const local = (time: number) => new Date(time + zone);
const localDay = (time: number) => local(time).toISOString().slice(0, 10);

function closedToday(day: string, now: number) {
  const clock = local(now);
  return Number.isFinite(clock.getTime()) && day === localDay(now) &&
    clock.getUTCDay() >= 1 && clock.getUTCDay() <= 5 && clock.getUTCHours() >= 15;
}

interface Bar {
  day: string;
  close: number;
  amount: number;
}

function barsOf(raw: Record<string, unknown>, now: number): Bar[] | null {
  if (!raw) return null;
  const { timestamp, close, amount } = raw;
  if (!Array.isArray(timestamp) || !Array.isArray(close) || !Array.isArray(amount) ||
      timestamp.length !== 2 || close.length !== 2 || amount.length !== 2) return null;

  const rows: Bar[] = [];
  for (let i = 0; i < 2; i++) {
    const t = timestamp[i];
    if (!Number.isSafeInteger(t) || t > now || t < now - 21 * 86400000 ||
        !Number.isFinite(close[i]) || close[i] <= 0 ||
        !Number.isFinite(amount[i]) || amount[i] <= 0 ||
        [0, 6].includes(local(t).getUTCDay())) return null;
    rows.push({ day: localDay(t), close: close[i], amount: amount[i] });
  }
  return rows.sort((a, b) => a.day < b.day ? 1 : -1);
}

/** Read the two latest unadjusted daily bars in one request. The date on a
 * daily candle identifies the session, not necessarily the hour of close.
 * No current session on holidays, no key, no permission, or no data => skip. */
export async function loadRecap(
  day: string, fetcher: typeof fetch = fetch, apiKey = '', now = Date.now(),
): Promise<string | null> {
  if (!apiKey.trim() || !closedToday(day, now)) return null;
  const query = new URLSearchParams({
    symbols: indices.map(([symbol]) => symbol).join(','), period: '1d', adjust: 'none', count: '2',
  });
  try {
    const res = await fetcher('https://api.quantdash.net/v1/klines/batch?' + query, {
      method: 'GET', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(8000),
      cache: 'no-store', headers: { 'User-Agent': 'QuantDash-MarketLab/1.0', 'X-API-Key': apiKey.trim(), Accept: 'application/json' },
    });
    if (res.status !== 200 || res.redirected) {
      await res.body?.cancel();
      return null;
    }
    const result = await readProviderJson(res, 64 * 1024);
    if (result.code !== undefined && result.code !== 0 && result.code !== 200) return null;
    const lines = ['QuantDash｜A 股指数收盘摘要 ' + day];
    let priorDay = '', turnover = 0;
    for (const [symbol, label] of indices) {
      const rows = barsOf(result.data?.[symbol], now);
      if (!rows) return null;
      const [current, prior] = rows;
      if (current.day !== day || prior.day >= day || (priorDay && prior.day !== priorDay)) return null;
      priorDay = prior.day;
      const pct = (current.close / prior.close - 1) * 100;
      if (!Number.isFinite(pct)) return null;
      lines.push(label + ' ' + current.close.toFixed(2) + ' 点（' + (pct >= 0 ? '+' : '') + pct.toFixed(2) + '%）');
      // The ChiNext index is already covered by Shenzhen turnover.
      if (symbol !== '399006.SZ') turnover += current.amount;
    }
    if (!Number.isFinite(turnover)) return null;
    lines.push('沪深成交 ' + (turnover / 1e8).toFixed(2) + ' 亿元',
      '来源 QuantDash 未复权日线，涨跌幅相对 ' + priorDay + ' 收盘。仅供研究。');
    return lines.join('\n');
  } catch {
    // The absence of verified data must never trigger a sample or prior-day fallback.
    return null;
  }
}

const unfinished = /草稿|待补充|演示|示例|样例|模拟(?:数据|行情|复盘|报告|样本|版)|虚构|合成数据|样本股|测试数据|(?:^|[^a-z])(?:demo|draft|mock|synthetic|example)(?![a-z])/i;
const savedBytes = 8 * 1024 * 1024;

function once(text: string, expression: RegExp) {
  const match = expression.exec(text);
  return match && !expression.exec(text) ? match.slice(1) : null;
}

/** Accept only a same-day market-report v0.2.5 final Markdown from a trusted
 * operator. Validation cannot prove provenance. Forward only numeric fields. */
export function extractRecap(day: string, markdown: string, now = Date.now()): string | null {
  if (!closedToday(day, now) || typeof markdown !== 'string' || markdown.length > savedBytes ||
      new TextEncoder().encode(markdown).length > savedBytes) return null;
  const text = markdown.replace(/\r\n/g, '\n');
  const weekday = '日一二三四五六'[local(now).getUTCDay()];
  if (!text.startsWith('# A 股收盘笔记｜' + day + '　星期' + weekday + '\n\nmarket-report v0.2.5\n\n') ||
      unfinished.test(text) || !text.includes('\n## 标签资料\n\n[〔') || !text.endsWith(')\n')) return null;
  const sections = ['一　','二　','三　','四　','五　','六　','七　','附录 A　','附录 B　','附录 C　',
    '附录 D　','附录 E　','附录 F　','附录 G　','数据来源及口径','题材逐股清单','标签资料'];
  let i = 0;
  for (const heading of text.matchAll(/^## /gm)) {
    if (i >= sections.length || !text.startsWith(sections[i++], heading.index + 3)) return null;
  }
  if (i !== sections.length) return null;

  const sampled = once(text, /^## 数据来源及口径\n\nQuantDash · CN_Stock、标的限价、未复权日线及分钟线。北京时间。数据采样 (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+08:00)。快照 (\d{1,6}) 行，有效 (\d{1,6}) 家，/gm);
  const summary = once(text, /^沪深两市成交 (\d{1,3}(?:,\d{3}){0,2}\.\d\d) 亿元。沪深北 (\d{1,3}(?:,\d{3})?) 只有效股票中，(\d{1,3}(?:,\d{3})?) 只高开，(\d{1,3}(?:,\d{3})?) 只高开后收跌。个股涨跌幅中位数为 ([+-]\d{1,3}\.\d\d%)。$/gm);
  const breadth = once(text, /^### 个股涨跌分布\n\n上涨 (\d{1,6}) 家，平盘 (\d{1,6}) 家，下跌 (\d{1,6}) 家。/gm);
  const sentiment = once(text, /^## 六　短线情绪\n\n触及涨停 (\d{1,6}) 家，收盘封住 (\d{1,6}) 家，炸板 (\d{1,6}) 家，炸板率 (\d{1,3}\.\d%|无样本)。跌停 (\d{1,6}) 家，/gm);
  if (!sampled || !summary || !breadth || !sentiment) return null;
  const [timestamp, total, valid] = sampled;
  const sampleTime = Date.parse(timestamp);
  if (!Number.isFinite(sampleTime) || !timestamp.startsWith(day + 'T') ||
      sampleTime > now || !closedToday(day, sampleTime)) return null;

  const [amount, count, gapUp, reversed, median] = summary;
  const [up, flat, down] = breadth.map(Number);
  const [touched, closed, broken, , lower] = sentiment.map(Number);
  const rate = sentiment[3];
  const n = Number(valid);
  const number = (value: string) => Number(value.replaceAll(',', ''));
  if (!n || n > Number(total) || number(amount) <= 0 || n !== number(count) ||
      n !== up + flat + down || number(gapUp) > n || number(reversed) > Math.min(down, number(gapUp)) ||
      touched !== closed + broken || Math.max(touched, lower) > n ||
      (touched ? rate === '无样本' || Math.abs(parseFloat(rate) - broken / touched * 100) > 0.050001
        : rate !== '无样本')) return null;

  return [
    'QuantDash｜A 股收盘复盘 ' + day,
    '沪深成交 ' + amount + ' 亿元，涨跌幅中位数 ' + median,
    '沪深北 ' + count + ' 家有效股票，上涨 ' + up + ' 家，平盘 ' + flat + ' 家，下跌 ' + down + ' 家',
    '涨停 ' + closed + ' 家，炸板 ' + broken + ' 家，跌停 ' + lower + ' 家',
    '北京时间 ' + timestamp.slice(11, 16) + ' 采样，仅供研究。',
  ].join('\n');
}
