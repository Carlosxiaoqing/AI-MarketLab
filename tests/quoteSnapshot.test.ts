import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { marketRouter } from '../backend/market.ts';
import { applyQuoteSnapshot, formatQuoteTime, getTencentSymbol, getEastmoneyId, hasConfirmedQuote, markQuoteFailure, mergeAuthoritativeBar, parseTencentSnapshot } from '../src/utils/quoteSnapshot.ts';
import { fetchLatestQuote, queryKlineData, clearStockKlineCache, getCachedKline } from '../src/services/quantdashService.ts';
import { POPULAR_STOCKS } from '../src/data/mockStocks.ts';
import type { StockSymbol, KlineBar } from '../src/types/stock.ts';
const stock = { ...POPULAR_STOCKS[0], low: 1301.68, high: 9999 };
function fields() {
  const f=Array(50).fill('');
  Object.assign(f,{1:'Test',2:'600519',3:'1337.37',4:'1329.00',5:'1322.50',6:'25079',30:'20261019120557',31:'8.37',32:'0.63',33:'1348.60',34:'1321.00',37:'335973',38:'0.20',39:'20.5'});
  return f;
}

test('GBK upstream names survive the UTF-8 proxy and frontend quote reader', async () => {
  const f = fields();
  // A fixed GBK byte fixture avoids encoding it with the decoder under test.
  const upstream = Buffer.concat([
    Buffer.from('v_sh600519="' + f[0] + '~'),
    Buffer.from('b9f3d6ddc3a9cca8', 'hex'), // 贵州茅台
    Buffer.from('~' + f.slice(2).join('~') + '";'),
  ]);
  const app = express();
  app.use('/api/quote', marketRouter((async () => new Response(upstream, {
    headers: { 'Content-Type': 'text/plain; charset=GBK' },
  })) as typeof fetch));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const original = globalThis.fetch;
  try {
    const response = await original(base + '/api/quote/q=sh600519');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type')!, /charset=utf-8/i);
    assert.equal((await response.text()).split('~')[1], '贵州茅台');
    globalThis.fetch = ((input, init) => original(new URL(String(input), base), init)) as typeof fetch;
    const quote = await fetchLatestQuote(stock);
    assert.equal(quote?.name, '贵州茅台');
    assert.equal(quote?.price, 1337.37);
    assert.equal(applyQuoteSnapshot(stock, quote!).name, '贵州茅台');
  } finally {
    globalThis.fetch = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
test('explicit exchange suffix wins over ambiguous 000001 routing',()=>{
  const bank={...stock,symbol:'000001.SZ',quoteId:'1.000001'} as StockSymbol;
  const index={...stock,symbol:'000001.SH',quoteId:undefined} as StockSymbol;
  assert.equal(getTencentSymbol(bank),'sz000001');assert.equal(getEastmoneyId(bank),'0.000001');
  assert.equal(getTencentSymbol(index),'sh000001');assert.equal(getEastmoneyId(index),'1.000001');
  assert.equal(getTencentSymbol({...stock,market:'HK',symbol:'0700.HK'}),'hk00700');
  assert.equal(getTencentSymbol({...stock,market:'US',symbol:'AAPL'}),'usAAPL');
});
test('a quote replaces the entire daily snapshot and carries upstream time',()=>{
  const q=parseTencentSnapshot(fields(),stock)!;
  const current=applyQuoteSnapshot(stock,q);
  assert.equal(current.price,1337.37);assert.equal(current.changePercent,0.63);
  assert.equal(current.low,1321);assert.equal(current.high,1348.6);
  assert.equal(current.volume,2507900);assert.equal(current.open,1322.5);assert.equal(current.amount,3359730000);
  assert.equal(current.quoteTimestamp,'20261019120557');assert.equal(current.quoteStatus,'live');
  assert.equal(formatQuoteTime(current.quoteTimestamp),'2026-10-19 12:05:57');
});
test('zero values are valid; missing prices cannot borrow catalog values',()=>{
  const f=fields();f[3]=f[4];f[6]='0';f[31]='0';f[32]='0';f[37]='0';f[38]='0';f[39]='0';
  const q=parseTencentSnapshot(f,stock)!;
  assert.equal(q.price,1329);assert.equal(q.change,0);assert.equal(q.changePercent,0);
  assert.equal(q.volume,0);assert.equal(q.amount,0);assert.equal(q.turnoverRate,0);assert.equal(q.peTTM,0);
  f[3]='--';f[32]='0.63';assert.equal(parseTencentSnapshot(f,stock),null);
  f[3]='Infinity';assert.equal(parseTencentSnapshot(f,stock),null);
  f[3]='1337.37';f[2]='300750';assert.equal(parseTencentSnapshot(f,stock),null);
});
test('change and percentage always come from the same price and previous close',()=>{
  const f=fields();f[31]='999';f[32]='-99';
  const q=parseTencentSnapshot(f,stock)!;assert.equal(q.change,8.37);assert.equal(q.changePercent,0.63);
  const current=applyQuoteSnapshot(stock,{...q,change:-999,changePercent:-99});
  assert.equal(current.change,8.37);assert.equal(current.changePercent,0.63);
});
test('late older replies, wrong symbols and unavailable data never replace a good quote',()=>{
  const q=parseTencentSnapshot(fields(),stock)!;const current=applyQuoteSnapshot(stock,q);
  assert.equal(applyQuoteSnapshot(current,{...q,price:100,timestamp:'20261019110000'}),current);
  assert.equal(applyQuoteSnapshot(current,{...q,price:100,symbol:'000001.SZ'}),current);
  assert.equal(applyQuoteSnapshot(current,{...q,price:0}),current);
  const stale=markQuoteFailure(current);assert.equal(stale.quoteStatus,'stale');assert.equal(stale.price,1337.37);
  assert.equal(stale.quoteTimestamp,current.quoteTimestamp);assert.ok(hasConfirmedQuote(stale));
  assert.equal(markQuoteFailure(stock).quoteStatus,'unavailable');assert.equal(hasConfirmedQuote(stock),false);
});
test('historical candle updates cannot mutate the current quotation',()=>{
  const current=applyQuoteSnapshot(stock,parseTencentSnapshot(fields(),stock)!);
  const bars:KlineBar[]=[{date:'2026-10-19 11:29',open:100,high:102,low:99,close:101,volume:10,amount:1000,dataOrigin:'market'}];
  const next=mergeAuthoritativeBar(bars,{...bars[0],date:'2026-10-19 11:30',close:100});
  assert.equal(next.at(-1)!.close,100);assert.equal(current.price,1337.37);assert.equal(current.changePercent,0.63);
  assert.equal(mergeAuthoritativeBar(next,{...bars[0],date:'2026-10-18 11:30'}),next);
});
test('invalid direct quotes fall back to a complete snapshot, not a partial synthetic quote',async()=>{
  const original=globalThis.fetch;const seen:string[]=[];const valid=fields(),invalid=fields();invalid[3]='--';
  globalThis.fetch=(async(input)=>{
    const url=String(input);seen.push(url);
    if(url.startsWith('/api/quote/')) return new Response('v_sh600519="'+invalid.join('~')+'";');
    return Response.json({data:{sh600519:{qt:{sh600519:valid}}}});
  }) as typeof fetch;
  try {
    const q=await fetchLatestQuote(stock);assert.equal(q!.price,1337.37);assert.equal(q!.source,'腾讯分时快照');
    assert.equal(seen.length,2);
  } finally {globalThis.fetch=original;}
});
test('a cached real K line keeps its own prices without becoming a quote',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=(async()=>new Response('var('+JSON.stringify([{day:'2026-10-19 11:30:00',open:'80',high:'81',low:'79',close:'80',volume:'100',amount:'8000'}])+')')) as typeof fetch;
  clearStockKlineCache();
  try {
    const data=await queryKlineData(stock,'1m');
    assert.equal(data.data.bars.at(-1)!.close,80);assert.equal('updatedStock' in data,false);
    assert.equal(getCachedKline(stock.symbol,'1m',1337.37)!.data.bars.at(-1)!.close,80);
  } finally {clearStockKlineCache();globalThis.fetch=original;}
});
