import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { queryKlineData, clearStockKlineCache, getCachedKline, getKlineRefreshMs } from '../src/services/quantdashService.ts';
import { parseTencentKlineBars } from '../src/utils/marketData.ts';
import { POPULAR_STOCKS } from '../src/data/mockStocks.ts';
const stock={...POPULAR_STOCKS[0],symbol:'002172.SZ',quoteId:'0.002172'};
const fixtures = Object.fromEntries(['day','week','month'].map((period)=>[period,JSON.parse(readFileSync(new URL('./fixtures/tencent-'+period+'.json',import.meta.url),'utf8'))]));
const realFetch=globalThis.fetch;

test('the screenshot stock loads day/week/month/quarter/year when Eastmoney returns 502',async()=>{
  try {
    for(const interval of ['1d','1w','1mo','1q','1y'] as const) {
      clearStockKlineCache();
      const period=interval==='1d'?'day':interval==='1w'?'week':'month';
      globalThis.fetch=(async(input)=>{
        const url=new URL(String(input),'http://localhost');
        if(url.pathname.startsWith('/api/kline/'))return new Response('',{status:502});
        assert.equal(url.pathname,'/api/minute/appstock/app/fqkline/get');
        const param=url.searchParams.get('param')!.split(',');
        assert.equal(param[0],'sz002172');assert.equal(param[1],period);assert.equal(param[5],'');
        return Response.json(fixtures[period]);
      }) as typeof fetch;
      const response=await queryKlineData(stock,interval,'',true);
      assert.equal(response.code,200,interval);assert.match(response.source,/腾讯/);
      assert.equal(response.data.bars.at(-1)!.date,'2026-10-19');
      assert.equal(response.data.bars.at(-1)!.close,5.67);
      assert.ok(response.data.bars.every((bar)=>bar.dataProvider==='tencent'&&bar.adjustment==='none'));
      if(interval==='1d') {
        assert.equal(response.data.bars.at(-1)!.volume,76342400);
        assert.equal(response.data.bars.at(-1)!.amountAvailable,false);
      }
    }
  } finally{globalThis.fetch=realFetch;clearStockKlineCache();}
});
test('a hung primary source cannot hold up a healthy alternate and is cancelled after success',async()=>{
  let aborted=false;
  try {
    globalThis.fetch=(async(input,init)=>{
      if(String(input).startsWith('/api/kline/'))return await new Promise<Response>((_,reject)=>{
        init!.signal!.addEventListener('abort',()=>{aborted=true;reject(new Error('cancelled'));},{once:true});
      });
      return Response.json(fixtures.day);
    }) as typeof fetch;
    const started=performance.now();
    let timer:ReturnType<typeof setTimeout>;
    const result=await Promise.race([queryKlineData(stock,'1d','',true),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Healthy source was blocked')),1000);})]).finally(()=>clearTimeout(timer!));
    assert.equal(result.code,200);assert.ok(performance.now()-started<1000);assert.equal(aborted,true);
  } finally{globalThis.fetch=realFetch;clearStockKlineCache();}
});
test('fast minute fallback also works while the primary request hangs',async()=>{
  const sina=[{day:'2026-10-19 13:40:00',open:'5.66',high:'5.68',low:'5.65',close:'5.67',volume:'12000',amount:'68040'}];
  try {
    globalThis.fetch=(async(input,init)=>{
      if(String(input).startsWith('/api/kline/'))return await new Promise<Response>((_,reject)=>{
        init!.signal!.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true});
      });
      return new Response('var('+JSON.stringify(sina)+')');
    }) as typeof fetch;
    const result=await queryKlineData(stock,'5m','',true);
    assert.equal(result.code,200);assert.equal(result.data.bars[0].volume,12000);assert.match(result.source,/新浪/);
  } finally{globalThis.fetch=realFetch;clearStockKlineCache();}
});
test('adjusted Tencent keys and malformed bars cannot masquerade as raw-price history',async()=>{
  const raw=fixtures.day.data.sz002172.day;
  assert.ok(parseTencentKlineBars(raw,'CN').length>0);
  assert.deepEqual(parseTencentKlineBars([['2026-10-19','5','0','6','4','10']],'CN'),[]);
  try {
    globalThis.fetch=(async(input)=>{
      if(String(input).startsWith('/api/kline/'))return new Response('',{status:502});
      return Response.json({data:{sz002172:{qfqday:raw}}});
    }) as typeof fetch;
    assert.equal((await queryKlineData(stock,'1d','',true)).code,503);
  } finally{globalThis.fetch=realFetch;clearStockKlineCache();}
});
test('an expired cache stays immediately available during reload but is not returned as fresh',async()=>{
  const realNow=Date.now;let now=realNow();
  try{
    Date.now=()=>now;
    globalThis.fetch=(async(input)=>String(input).startsWith('/api/kline/')?new Response('',{status:502}):Response.json(fixtures.day)) as typeof fetch;
    const good=await queryKlineData(stock,'1d','',true);
    now+=getKlineRefreshMs('1d')+1;
    assert.equal(getCachedKline(stock.symbol,'1d'),null);
    assert.deepEqual(getCachedKline(stock.symbol,'1d',undefined,true)!.data,good.data);
    now+=25*60*60*1000;
    assert.equal(getCachedKline(stock.symbol,'1d',undefined,true),null);
  }finally{Date.now=realNow;globalThis.fetch=realFetch;clearStockKlineCache();}
});
test('a failed load releases the pending request so the next automatic retry can recover',async()=>{
  try{
    globalThis.fetch=(async()=>new Response('',{status:502})) as typeof fetch;
    assert.equal((await queryKlineData(stock,'1d','',true)).code,503);
    globalThis.fetch=(async(input)=>String(input).startsWith('/api/kline/')?new Response('',{status:502}):Response.json(fixtures.day)) as typeof fetch;
    const recovered=await queryKlineData(stock,'1d','',true);
    assert.equal(recovered.code,200);assert.equal(recovered.data.bars.at(-1)!.close,5.67);
  }finally{globalThis.fetch=realFetch;clearStockKlineCache();}
});
