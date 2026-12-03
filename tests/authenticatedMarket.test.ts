import test from 'node:test';
import assert from 'node:assert/strict';
import { QuantDashMarketClient, parseApiBars, parseApiQuote, apiSymbol, apiPeriod, retryDelay, MarketApiError } from '../src/services/authenticatedMarketService.ts';
import { createPreviewHandler } from '../deploy/cloudflare-preview.ts';
import { generateBrowserSnippet } from '../src/services/browserSnippetService.ts';
import type { StockSymbol } from '../src/types/stock.ts';
const stock = { symbol:'600519.SH', name:'Test', market:'CN' } as StockSymbol;
const compact = {timestamp:[1792636200000,1792639800000],open:[10,11],high:[12,13],low:[9,10],close:[11,12],volume:[100,200],amount:[1000,2000]};
const envelope=(data:unknown,status=200,headers={})=>Response.json({status,headers,body:Buffer.from(JSON.stringify(data)).toString('base64')});
test('API symbol and period mapping match the installed SDK without requesting unsupported 120m',()=>{
 assert.equal(apiSymbol({...stock,symbol:'AAPL',market:'US'}),'AAPL.US');
 assert.equal(apiPeriod('1mo'),'1M');assert.equal(apiPeriod('1q'),'1Q');assert.equal(apiPeriod('1y'),'1Y');assert.equal(apiPeriod('120m'),'60m');
 assert.throws(()=>apiSymbol({...stock,symbol:'../secret'}),MarketApiError);
});
test('API bars preserve source units and millisecond market times; invalid OHLC is rejected',()=>{
 const bars=parseApiBars(compact,stock,'60m');assert.equal(bars.length,2);assert.equal(bars[0].volume,100);assert.equal(bars[0].dataProvider,'quantdash');assert.equal(bars[0].adjustment,'none');
 assert.match(bars[0].date,/^2026-10-22 /);assert.equal(parseApiBars(compact,stock,'120m')[0].volume,300);
 assert.throws(()=>parseApiBars({...compact,timestamp:[123,124]},stock,'1d'),MarketApiError);
 assert.throws(()=>parseApiBars({...compact,open:[10]},stock,'1d'),MarketApiError);
 assert.throws(()=>parseApiBars({...compact,low:[99,99]},stock,'1d'),MarketApiError);
});
test('quote price, change and upstream timestamp use one authenticated snapshot',()=>{
 const raw={symbol:stock.symbol,last_price:12,prev_close:10,timestamp:compact.timestamp[0],volume:100,amount:1000,ext:{name:'API Name'}};
 const quote=parseApiQuote(raw,stock)!;assert.equal(quote.changePercent,20);assert.equal(quote.volume,100);assert.match(quote.timestamp!,/^2026-10-22/);
 assert.equal(parseApiQuote({...raw,symbol:'000001.SZ'},stock),null);assert.equal(parseApiQuote({...raw,timestamp:0},stock),null);
});
test('no key performs no network request, and authenticated history bypasses public routes and caches',async t=>{
 let calls=0;t.mock.method(globalThis,'fetch',async(input: RequestInfo | URL,init?: RequestInit)=>{calls++;assert.equal(input,'/api/market/http');assert.equal(init?.cache,'no-store');
 const body=JSON.parse(String(init?.body));assert.equal(body.headers['X-API-Key'],'test-key');assert.equal(new URL(body.url).searchParams.get('adjust'),'none');return envelope({data:compact});});
 await assert.rejects(new QuantDashMarketClient('').history(stock,'1d'),/密钥/);assert.equal(calls,0);
 const client=new QuantDashMarketClient('test-key');await client.history(stock,'1d');await client.history(stock,'1d');assert.equal(calls,2);client.dispose();
});
test('quotes use one authenticated batch and canonical US symbols',async t=>{
 let calls=0;t.mock.method(globalThis,'fetch',async(_input: RequestInfo | URL,init?: RequestInit)=>{calls++;const target=new URL(JSON.parse(String(init?.body)).url);assert.equal(target.searchParams.get('symbols'),'600519.SH,AAPL.US');
 return envelope({data:[{symbol:'AAPL.US',last_price:12,prev_close:10,timestamp:compact.timestamp[0]}]});});
 const q=await new QuantDashMarketClient('test').quotes([stock,{...stock,symbol:'AAPL',market:'US'}]);assert.equal(calls,1);assert.equal(q.AAPL.price,12);assert.equal(q[stock.symbol],undefined);
});
test('401 stops retries, 403 stops this query, and diagnostics never expose upstream error text',async t=>{
 for(const status of [401,403]){
 let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return envelope({message:'private-key'},status);});
 const client=new QuantDashMarketClient('private-key');for(let i=0;i<2;i++)await assert.rejects(client.history(stock,'1d'),error=>error instanceof MarketApiError && error.status===status && !error.message.includes('private-key'));
 assert.equal(calls,1);client.dispose();t.mock.restoreAll();
 }
});
test('429 shares cooldown across requests and honors upstream retry interval',async t=>{
 let now=1000,calls=0;t.mock.method(Date,'now',()=>now);t.mock.method(globalThis,'fetch',async()=>{calls++;return calls===1?envelope({retry_after_ms:2500},429):envelope({data:compact});});
 const client=new QuantDashMarketClient('test');await assert.rejects(client.history(stock,'1d'),e=>e instanceof MarketApiError && e.retryMs===2500);
 await assert.rejects(client.quotes([stock]),MarketApiError);assert.equal(calls,1);now+=2501;await client.history(stock,'1d');assert.equal(calls,2);
 assert.equal(retryDelay(new MarketApiError(401),1),Infinity);assert.equal(retryDelay(new MarketApiError(429,2500),1),2500);client.dispose();
});
test('changing key sessions aborts pending requests',async t=>{
 let aborted=false;t.mock.method(globalThis,'fetch',async(_input: RequestInfo | URL,init?: RequestInit)=>new Promise<Response>((_resolve,reject)=>{init?.signal?.addEventListener('abort',()=>{aborted=true;reject(new Error('aborted'));});}));
 const client=new QuantDashMarketClient('test');const result=client.history(stock,'1d');client.dispose();await assert.rejects(result,/aborted/);assert.equal(aborted,true);
});
test('page proxy requires its own marker and key, preserves Retry-After, and does not cache authenticated data',async()=>{
 let calls=0;const app=createPreviewHandler((async(_url,init)=>{calls++;assert.equal(new Headers(init?.headers).get('X-API-Key'),'test');return Response.json({retry_after_ms:2000},{status:429,headers:{'Retry-After':'2'}});}) as typeof fetch,()=>{});
 const req=(key='test',marker='web-market')=>new Request('https://preview.example/api/market/http',{method:'POST',headers:{Origin:'https://preview.example','X-QuantDash-Client':marker,'Content-Type':'application/json'},body:JSON.stringify({method:'GET',url:'https://api.quantdash.net/v1/quotes?symbols=600519.SH',headers:{'X-API-Key':key}})});
 const assets={ASSETS:{fetch:async()=>new Response('asset')}};
 assert.equal((await app.fetch(req(''),assets)).status,401);assert.equal((await app.fetch(req('test','browser-python'),assets)).status,403);assert.equal(calls,0);
 for(let i=0;i<2;i++){const response=await app.fetch(req(),assets);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal((await response.json()).headers['retry-after'],'2');}assert.equal(calls,2);
});
test('built-in SDK and Excel examples query independently and never reference candles',()=>{
 for(const excel of [false,true])for(const interval of ['1d','timeline','120m'] as const){const code=generateBrowserSnippet(excel,{symbol:'AAPL',stockName:'Test',interval});assert.match(code,/MARKETLAB_API_KEY/);assert.match(code,/qd\.klines\./);assert.equal(/\bcandles\b/.test(code),false);assert.match(code,/AAPL.US/);if(interval==='timeline')assert.match(code,/qd\.klines\.intraday/);}
});

test('MarketLab examples use the product namespace without embedding the upstream brand or credentials',async()=>{
 const {generateSnippet}=await import('../src/services/codeSnippetService.ts');
 const {generateStrategyPython,generateOrderBookPython}=await import('../src/services/strategyPythonService.ts');
 const examples=['sdk','pandas_excel','requests'].map(tab=>generateSnippet({symbol:'600519.SH',stockName:'Test',interval:'1d',tab:tab as any}));
 examples.push(generateStrategyPython('dual_ma',stock),generateOrderBookPython(stock));
 for(const code of examples){assert.equal(/quantdash/i.test(code),false);assert.match(code,/MARKETLAB_API_KEY/);}
});
