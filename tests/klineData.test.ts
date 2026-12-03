import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { KLINE_PERIODS, parseEastmoneyBars, normalizeBars, rollupMonthlyBars, parseTencentMinutePoints, formatChartVolume, timelineOffset, nearestTimelineIndex, candleChange } from '../src/utils/marketData.ts';
import { queryKlineData, clearStockKlineCache, getCachedKline } from '../src/services/quantdashService.ts';
import { getChinaDateTime, isAsharesTradingTime } from '../src/utils/klineIncremental.ts';
import { enrichAllIndicators } from '../src/utils/indicators.ts';
import { POPULAR_STOCKS } from '../src/data/mockStocks.ts';
import type { KlineBar, KlineInterval } from '../src/types/stock.ts';
const stock = Object.freeze({ ...POPULAR_STOCKS[0] });
const audit = JSON.parse(readFileSync(new URL('./fixtures/klineFeeds.json', import.meta.url), 'utf8'));
const recorded = (feed: string, period: number) => audit.results.find((item: any) => item.feed === feed && item.period === period).bars;
const realFetch = globalThis.fetch;

test('recorded feeds: every minute period and day/week/month retain timestamps, OHLC and consistent share units', async () => {
  try {
    for (const interval of ['1m','5m','15m','30m','60m','120m','1d','1w','1mo'] as const) {
      clearStockKlineCache();
      let calls = 0;
      const config = KLINE_PERIODS[interval], lines = recorded('eastmoney', config.klt);
      globalThis.fetch = (async (input) => {
        const url = new URL(String(input), 'http://localhost');
        if (!url.pathname.startsWith('/api/kline/')) return new Response('', {status: 502});
        calls++;
        assert.equal(url.pathname, '/api/kline/api/qt/stock/kline/get');
        assert.equal(url.searchParams.get('klt'), String(config.klt));
        assert.equal(url.searchParams.get('fqt'), '0');
        assert.equal(url.searchParams.get('secid'), '1.600519');
        return Response.json({ data: { klines: lines } });
      }) as typeof fetch;
      const response = await queryKlineData(stock, interval, '', true);
      assert.equal(response.code, 200, interval); assert.equal(calls, 1);
      const last = response.data.bars.at(-1)!, raw = lines.at(-1).split(',');
      assert.equal(last.date, raw[0]); assert.equal(last.close, 1337.37);
      assert.equal(last.volume, Number(raw[5]) * 100);
      assert.equal(last.high, Number(raw[3])); assert.equal(last.low, Number(raw[4]));
      assert.ok(response.data.bars.every((bar) => bar.dataOrigin === 'market' && bar.dataProvider === 'eastmoney' && bar.adjustment === 'none'));
      if (['1d', '1w'].includes(interval)) assert.equal(last.date, '2026-10-19');
    }
  } finally { globalThis.fetch = realFetch; clearStockKlineCache(); }
});

function months(): KlineBar[] {
  const bars: KlineBar[] = [];
  for (let year = 2025; year <= 2026; year++) for (let month = 1; month <= (year === 2025 ? 12 : 10); month++) {
    const open = 100 + (year - 2025) * 20 + month;
    bars.push({ date: year === 2026 && month === 10 ? '2026-10-19' : new Date(Date.UTC(year, month, 0)).toISOString().slice(0,10),
      open, close: open + 1, high: open + 3, low: open - 2, volume: 1000, amount: open * 1000,
      dataOrigin: 'market', dataProvider: 'eastmoney', volumeUnit: 'shares' });
  }
  return bars;
}
test('quarter/year aggregate calendar months, preserving the current partial period and IPO year', async () => {
  const monthly = months(), annual = rollupMonthlyBars(monthly, '1y'), quarterly = rollupMonthlyBars(monthly, '1q');
  assert.equal(annual.length, 2); assert.equal(annual[0].open, 101); assert.equal(annual[0].close, 113);
  assert.equal(annual[0].high, 115); assert.equal(annual[0].low, 99); assert.equal(annual[0].volume, 12000);
  assert.equal(annual[1].date, '2026-10-19'); assert.equal(annual[1].open, 121); assert.equal(annual[1].close, 131);
  assert.equal(annual[1].volume, 10000); assert.equal(quarterly.length, 8);
  assert.equal(quarterly.at(-1)!.volume, 1000); assert.equal(quarterly.at(-2)!.volume, 3000);
  assert.equal(rollupMonthlyBars(monthly.slice(7), '1y')[0].open, 108);
  const lines = monthly.map((b) => [b.date,b.open,b.close,b.high,b.low,b.volume/100,b.amount].join(','));
  try {
    for (const interval of ['1q','1y'] as const) {
      globalThis.fetch = (async (input) => {
        const url = new URL(String(input),'http://localhost');
        if (!url.pathname.startsWith('/api/kline/')) return new Response('', {status: 502});
        assert.equal(url.searchParams.get('klt'),'103'); // 105 must never be used for years.
        assert.equal(url.searchParams.get('fqt'),'0');
        return Response.json({data:{klines:lines}});
      }) as typeof fetch;
      const result = await queryKlineData(stock, interval, '', true);
      assert.equal(result.data.bars.length, interval === '1y' ? 2 : 8);
      assert.equal(result.data.bars.at(-1)!.close, 131);
    }
  } finally { globalThis.fetch = realFetch; clearStockKlineCache(); }
});
test('invalid OHLC, impossible dates, zero prices and negative volume are rejected; duplicate dates sort once', () => {
  const bar = months()[0];
  const result = normalizeBars([{...bar,date:'2026-02-30'}, {...bar,close:0}, {...bar,high:1},
    {...bar,volume:-1}, {...bar,amount:NaN}, {...bar,date:'2026-01-02'}, bar, {...bar,close:102}]);
  assert.equal(result.length,2); assert.equal(result[0].date,bar.date); assert.equal(result[0].close,102);
  assert.deepEqual(parseEastmoneyBars(['2026-01-01,,100,101,99,1,100'], 'CN'), []);
});
test('fallback switches the WHOLE minute history; daily/weekly failures never use stale Sina daily bars or simulations', async () => {
  try {
    const sina = recorded('sina',5);
    const seen: string[] = [];
    globalThis.fetch = (async (input) => {
      const url=String(input); seen.push(url);
      if (url.startsWith('/api/kline/')) return Response.json({data:null});
      return new Response('var('+JSON.stringify(sina)+')');
    }) as typeof fetch;
    clearStockKlineCache();
    const response = await queryKlineData(stock,'5m','',true);
    assert.equal(response.code,200); assert.ok(response.data.bars.every((bar)=>bar.dataProvider==='sina'));
    assert.equal(response.data.bars.at(-1)!.volume,Number(sina.at(-1).volume));
    for(const interval of ['1d','1w'] as const) {
      seen.length=0;
      const failed=await queryKlineData(stock,interval,'',true);
      assert.equal(failed.code,503);assert.deepEqual(failed.data.bars,[]);
      assert.equal(seen.length,2);assert.ok(seen.every((url)=>!url.startsWith('/api/sina-kline/')));assert.ok(!failed.source.includes('演示'));
    }
  } finally { globalThis.fetch=realFetch; clearStockKlineCache(); }
});
test('failed refresh retains the last real chart and explicitly marks the failure', async () => {
  try {
    globalThis.fetch=(async()=>Response.json({data:{klines:recorded('eastmoney',101)}})) as typeof fetch;
    const good=await queryKlineData(stock,'1d','',true);
    globalThis.fetch=(async()=>{throw new Error('offline');}) as typeof fetch;
    const stale=await queryKlineData(stock,'1d','',true);
    assert.equal(stale.code,503);assert.deepEqual(stale.data,good.data);assert.match(stale.source,/更新失败/);
  } finally { globalThis.fetch=realFetch; clearStockKlineCache(); }
});
test('duplicate polls and manual refreshes share the initial request rather than replacing it',async()=>{
  let release!: (value:Response)=>void, calls=0;
  try{
    globalThis.fetch=(async(input)=>{
      if(!String(input).startsWith('/api/kline/'))return new Response('',{status:502});
      calls++;return await new Promise<Response>((resolve)=>{release=resolve;});
    }) as typeof fetch;
    const first=queryKlineData(stock,'1d','',true);
    const duplicate=queryKlineData(stock,'1d','',true);
    assert.equal(first,duplicate);assert.equal(calls,1);
    release(Response.json({data:{klines:['2026-10-19,100,110,120,90,1,10000']}}));
    const [a,b]=await Promise.all([first,duplicate]);
    assert.equal(a,b);assert.equal(a.code,200);assert.equal(getCachedKline(stock.symbol,'1d')!.data.bars[0].close,110);
  }finally{globalThis.fetch=realFetch;clearStockKlineCache();}
});

test('timeline uses cumulative volume/amount for VWAP, keeps exchange times and never fills a lunch gap',()=>{
  const points=parseTencentMinutePoints(['0932 11 3 3100','0931 10 2 2000','1200 999 99 999999',
    '0933 11 2 2200','1301 12 5 5500','1501 999 99 999999'],10,'CN');
  assert.deepEqual(points.map((p)=>p.time),['09:31','09:32','13:01']);
  assert.deepEqual(points.map((p)=>p.volume),[200,100,200]);
  assert.equal(points[1].avgPrice,3100/300);assert.equal(points[2].avgPrice,11);
  assert.equal(formatChartVolume(points[1].volume,'CN',points[1].volumeUnit),'1手');
  assert.equal(formatChartVolume(7400,'CN','shares'),'74手');
  assert.match(formatChartVolume(500,'HK','source'),/源单位/);
  assert.equal(timelineOffset('09:31','CN'),1);assert.equal(timelineOffset('11:30','CN'),120);
  assert.equal(timelineOffset('13:01','CN'),121);assert.equal(timelineOffset('15:00','CN'),240);
  assert.equal(timelineOffset('12:00','CN'),null);
  assert.equal(nearestTimelineIndex(points,121,'CN'),2);
});
test('chart candle returns use the previous close; no previous close means an explicitly labelled open basis',()=>{
  const [bar]=parseEastmoneyBars(['2026-10-19 11:30,1337.16,1337.37,1337.96,1336.20,77,10296020,0.13,0.01,0.15,0'], 'CN');
  const change=candleChange(bar);
  assert.equal(change.basis,'previousClose');assert.equal(change.amount,0.15);
  assert.equal(candleChange({...bar,previousClose:undefined}).basis,'open');
});
test('timezone handling and closing boundaries are deterministic; flat RSI is neutral',()=>{
  const cn=getChinaDateTime(new Date('2026-10-19T05:01:00Z'));
  assert.equal(cn.dateStr,'2026-10-19');assert.equal(cn.timeStr,'13:01');
  assert.ok(isAsharesTradingTime(new Date('2026-10-19T03:30:00Z')));
  assert.ok(!isAsharesTradingTime(new Date('2026-10-19T03:30:01Z')));
  assert.ok(!isAsharesTradingTime(new Date('2026-10-18T02:00:00Z')));
  const flat=enrichAllIndicators(Array.from({length:65},(_,i)=>({...months()[0],date:String(i),open:100,close:100,high:100,low:100})));
  assert.equal(flat.at(-1)!.ma60,100);assert.equal(flat.at(-1)!.macd,0);
  assert.equal(flat.at(-1)!.rsi6,50);assert.equal(flat.at(-1)!.rsi12,50);assert.equal(flat.at(-1)!.rsi24,50);
});

test('missing minute amounts retain real prices without inventing a VWAP',()=>{
  const points=parseTencentMinutePoints(['0930 10 2','0931 11 3'],10,'CN');
  assert.equal(points.length,2);assert.equal(points[1].price,11);assert.equal(points[1].volume,100);
  assert.equal(points[1].hasVwap,false);assert.equal(points[1].amountAvailable,false);
});
test('timeline can recover through the quote and one-minute gateways with a consistent trade date',async()=>{
  const fields=Array(50).fill('');
  Object.assign(fields,{1:'Test',2:'600519',3:'1337.37',4:'1329',5:'1322.50',6:'25079',30:'20261019120557',33:'1348.60',34:'1321',37:'335973'});
  try {
    globalThis.fetch=(async(input)=>{
      const url=String(input);
      if(url.startsWith('/api/minute/')) return new Response('unavailable',{status:503});
      if(url.startsWith('/api/quote/')) return new Response('v_sh600519="'+fields.join('~')+'";');
      return Response.json({data:{klines:recorded('eastmoney',1)}});
    }) as typeof fetch;
    const response=await queryKlineData(stock,'timeline','',true);
    assert.equal(response.code,200);assert.match(response.source,/东方财富/);
    assert.equal(response.data.tradeDate,'20261019');assert.equal(response.data.prevClose,1329);
    assert.equal(response.data.minutePoints!.at(-1)!.price,1337.37);
    assert.equal(response.data.minutePoints!.at(-1)!.time,'11:30');
    const points=response.data.minutePoints!;
    const volume=points.reduce((sum,p)=>sum+p.volume,0), amount=points.reduce((sum,p)=>sum+p.amount,0);
    assert.equal(points.at(-1)!.avgPrice,amount/volume);
    fields[30]='20261020093000';
    const mismatched=await queryKlineData(stock,'timeline','',true);
    assert.equal(mismatched.code,503);assert.deepEqual(mismatched.data,response.data);
  } finally {globalThis.fetch=realFetch;clearStockKlineCache();}
});
