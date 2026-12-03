import { HttpError } from './common.ts';
export interface Target { url: URL; ttl: number; referer: string }
const tencentSymbol = /^(?:(?:sh|sz|bj)\d{6}|hk[A-Za-z0-9]{1,8}|us[A-Za-z0-9._-]{1,20})$/;
function parameters(input: URL, rules: Record<string, (s: string) => boolean>) {
  for (const [key, value] of input.searchParams) {
    if (!Object.hasOwn(rules, key) || !rules[key](value) || input.searchParams.getAll(key).length !== 1) throw new HttpError(400, '行情参数不合法。');
  }
  for (const key of Object.keys(rules)) if (!input.searchParams.has(key)) throw new HttpError(400, '行情参数不完整。');
}
const match = (pattern: RegExp) => (s: string) => pattern.test(s);
export function marketTarget(raw: string): Target {
  if (raw.length > 2048 || !raw.startsWith('/api/') || /%2f|%5c/i.test(raw)) throw new HttpError(400, '行情请求不合法。');
  const u = new URL(raw, 'http://local');
  let origin = '', targetPath = '', ttl = 1000, referer = '';
  if (u.pathname.startsWith('/api/quote/q=')) {
    if (u.search || !tencentSymbol.test(u.pathname.slice('/api/quote/q='.length))) throw new HttpError(400, '股票代码不合法。');
    origin = 'https://qt.gtimg.cn'; targetPath = u.pathname.slice('/api/quote'.length); referer = 'https://finance.qq.com';
  } else if (u.pathname === '/api/minute/appstock/app/minute/query') {
    parameters(u, { code: match(tencentSymbol) });
    origin = 'https://web.ifzq.gtimg.cn'; targetPath = '/appstock/app/minute/query'; referer = 'https://gu.qq.com'; ttl = 1000;
  } else if (u.pathname === '/api/minute/appstock/app/fqkline/get') {
    parameters(u, { param: match(/^(?:sh|sz|bj)\d{6},(?:day|week|month),,,(?:[1-9]\d{0,2}|1\d{3}|2000),$/) });
    origin = 'https://web.ifzq.gtimg.cn'; targetPath = '/appstock/app/fqkline/get'; referer = 'https://gu.qq.com'; ttl = 15000;
  } else if (u.pathname === '/api/suggest/api/suggest/get') {
    const count = u.searchParams.get('count');
    const suggestRules: Record<string, (s: string) => boolean> = {
      input: (s) => s.trim().length > 0 && s.length <= 64 && !/[\u0000-\u001f]/.test(s),
      type: (s) => s === '14',
    };
    if (count != null) suggestRules.count = (s) => /^(?:[1-9]|1[0-9]|20)$/.test(s);
    parameters(u, suggestRules);
    origin = 'https://searchapi.eastmoney.com'; targetPath = '/api/suggest/get'; ttl = 30000;
  } else if (u.pathname === '/api/kline/api/qt/stock/kline/get') {
    parameters(u, {
      secid: match(/^\d{1,3}\.[A-Za-z0-9._-]{1,24}$/),
      fields1: (s) => s === 'f1,f2,f3,f4,f5,f6',
      fields2: (s) => s === 'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61',
      klt: match(/^(1|5|15|30|60|120|101|102|103)$/), fqt: (s) => s === '0',
      end: (s) => s === '20500101', lmt: match(/^(?:[1-9]\d{0,2}|1\d{3}|2000)$/),
    });
    origin = 'https://push2his.eastmoney.com'; targetPath = '/api/qt/stock/kline/get'; ttl = 10000;
  } else if (u.pathname === '/api/sina-kline/cn/api/jsonp_v2.php/var/CN_MarketData.getKLineData') {
    parameters(u, { symbol: match(/^(sh|sz|bj)\d{6}$/), scale: match(/^(1|5|15|30|60|120)$/),
      ma: (s) => s === 'no', datalen: match(/^(?:[1-9]\d{0,2}|1\d{3}|2000)$/) });
    origin = 'https://quotes.sina.cn'; targetPath = '/cn/api/jsonp_v2.php/var/CN_MarketData.getKLineData'; referer = 'https://finance.sina.com.cn'; ttl = 10000;
  } else throw new HttpError(404, '未开放此行情接口。');
  u.searchParams.sort();
  return { url: new URL(targetPath + u.search, origin), ttl, referer };
}
