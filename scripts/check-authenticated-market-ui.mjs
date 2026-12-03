import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
const base=process.env.BROWSER_TEST_URL || 'http://127.0.0.1:8788';
const out=process.env.BROWSER_TEST_OUTPUT || 'outputs/marketlab-rebrand-20261022';await mkdir(out,{recursive:true});
let browser;for(const channel of ['chrome','msedge']){try{browser=await chromium.launch({channel,headless:true});break;}catch{}}
if(!browser)throw new Error('Chrome or Edge required');
const results=[];
try{
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:mobile?{width:393,height:852}:{width:1440,height:1000},isMobile:mobile,hasTouch:mobile,acceptDownloads:true});
  const page=await context.newPage(),errors=[],calls=[],sdkCalls=[],publicCalls=[];
  let historyActive=0,maxHistoryActive=0;
  page.on('pageerror',e=>errors.push(String(e)));
  const fixture=(price)=>({timestamp:[1792636200000,1792639800000],open:[price-1,price],high:[price+1,price+2],low:[price-2,price-1],close:[price,price+1],volume:[100,200],amount:[1000,2000]});
  await context.route('**/api/**',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.pathname==='/api/config')return route.fulfill({json:{}});
   if(url.pathname==='/api/diagnostics')return route.fulfill({json:{ok:true}});
   if(['/api/market/http','/api/browser-python/http'].includes(url.pathname)){
    const body=request.postDataJSON(),target=new URL(body.url),key=body.headers['X-API-Key'] || body.headers['x-api-key'];
    assert.ok(key);assert.equal(target.searchParams.has('api_key'),false);
    const sdk=url.pathname.includes('browser-python');
    (sdk?sdkCalls:calls).push({path:target.pathname,time:Date.now(),key});
    let status=key==='invalid-test-key'?401:200,data;
    if(target.pathname==='/v1/quotes')data={data:(target.searchParams.get('symbols')||'').split(',').map(symbol=>({symbol,last_price:12,prev_close:10,open:10,high:13,low:9,volume:100,amount:1000,timestamp:1792639800000,ext:{name:'Test'}}))};
    else data={data:fixture(sdk?101:11)};
    if(status!==200)data={message:'invalid key'};
    if(!sdk && target.pathname.startsWith('/v1/klines')){
     historyActive++;maxHistoryActive=Math.max(maxHistoryActive,historyActive);
     await new Promise(resolve=>setTimeout(resolve,1400));historyActive--;
    }
    try{return await route.fulfill({json:{status,url:target.href,headers:{'content-type':'application/json'},body:Buffer.from(JSON.stringify(data)).toString('base64')}});}catch{return;}
   }
   publicCalls.push(url.pathname);return route.fulfill({status:503,body:'No public market fallback'});
  });
  await page.goto(base,{waitUntil:'domcontentloaded'});
  const drawer=page.locator('#code-drawer'),editor=page.getByRole('textbox',{name:'Python 代码编辑器'}),run=page.getByRole('button',{name:'在本机运行 Python',exact:true});
  await editor.waitFor();assert.match(await page.title(),/量研台.*MarketLab/);assert.equal(/quantdash|量化实验室/i.test(await page.locator('body').innerText()),false);assert.equal(/quantdash/i.test(await editor.inputValue()),false);assert.equal(await run.isDisabled(),true);assert.equal(calls.length,0);assert.equal(publicCalls.length,0);
  const setKey=async key=>{
   await page.locator('header').getByRole('button',{name:/设置行情密钥|已设置行情密钥/}).click();
   assert.equal(/quantdash/i.test(await page.locator('body').innerText()),false);
   await page.getByPlaceholder('粘贴您的 API 密钥').fill(key);await page.getByRole('button',{name:'保存配置',exact:true}).click();
   await page.getByPlaceholder('粘贴您的 API 密钥').waitFor({state:'hidden'});
  };
  await setKey('authenticated-test-key');
  await page.waitForFunction(()=>document.querySelector('#market-chart')?.textContent.includes('MarketLab API'),{},{timeout:30000});
  await new Promise(resolve=>setTimeout(resolve,4500));
  const histories=calls.filter(c=>c.path==='/v1/klines'),quotes=calls.filter(c=>c.path==='/v1/quotes');
  assert.ok(histories.length>=3);assert.ok(quotes.length>=4);assert.equal(maxHistoryActive,1,'slow history requests must not overlap');
  for(let i=1;i<quotes.length;i++)assert.ok(quotes[i].time-quotes[i-1].time>=850,'quote timer must not flood requests');
  assert.equal(publicCalls.length,0,'page must never request the public data gateways');
  await page.getByRole('button',{name:'暂停自动刷新',exact:true}).click();
  const paused=calls.length;await new Promise(resolve=>setTimeout(resolve,1800));assert.equal(calls.length,paused,'pause must stop new requests');
  await page.getByRole('button',{name:'恢复自动刷新',exact:true}).click();
  await new Promise(resolve=>setTimeout(resolve,1500));assert.ok(calls.length>paused,'resume must restart polling');
  const shareKey=drawer.getByRole('checkbox',{name:/本次代码使用行情密钥/});
  assert.equal(await shareKey.isChecked(),true,'new page defaults to sharing its configured key');
  if(!mobile){
   await page.getByRole('button',{name:'载入 Python 源码',exact:true}).first().click();
   await page.waitForFunction(()=>document.querySelector('textarea')?.value.includes('STRATEGY'),{}, {timeout:15000});
   assert.match(await editor.inputValue(),/STRATEGY/);
   assert.equal(await shareKey.isChecked(),true,'loading a strategy keeps the default key enabled');
   await drawer.getByRole('button',{name:'Python SDK',exact:true}).click();
   assert.equal(await shareKey.isChecked(),true);
   const before=sdkCalls.length;await run.click();await drawer.getByText('Python 脚本执行成功',{exact:true}).waitFor({timeout:180000});
   assert.ok(sdkCalls.length>before);assert.match(await drawer.innerText(),/MarketLab API 查询完成/);
   assert.ok(sdkCalls.every(c=>c.key==='authenticated-test-key'));
   await drawer.getByRole('button',{name:'原生 Requests',exact:true}).click();assert.equal(/quantdash/i.test(await editor.inputValue()),false);await run.click();
   await drawer.getByText('Python 脚本执行成功',{exact:true}).waitFor({timeout:180000});
   assert.match(await drawer.innerText(),/MarketLab Requests 查询完成/);
   const custom='import os\nprint("密钥状态", bool(os.getenv("MARKETLAB_API_KEY")))';
   await editor.fill(custom);
   assert.equal(await shareKey.isChecked(),true,'editing code does not disable the key');
   await run.click();await drawer.getByText('密钥状态 True',{exact:true}).waitFor({timeout:180000});
   assert.equal(await shareKey.isChecked(),true,'finishing a run does not disable the key');
   await shareKey.uncheck();await run.click();
   await drawer.getByText('密钥状态 False',{exact:true}).waitFor({timeout:180000});
   assert.equal(await shareKey.isChecked(),false,'opt-out remains after running');
   await page.getByRole('button',{name:'载入 Python 源码',exact:true}).first().click();
   await page.waitForFunction(()=>document.querySelector('textarea')?.value.includes('STRATEGY'),{}, {timeout:15000});
   assert.equal(await shareKey.isChecked(),false,'loading a strategy respects the explicit opt-out');
   await drawer.getByRole('button',{name:'Python SDK',exact:true}).click();
   assert.equal(await shareKey.isChecked(),false);assert.equal(await run.isDisabled(),true);
   await shareKey.check();assert.equal(await run.isEnabled(),true);
  }else{
   await drawer.getByRole('button',{name:'Excel 导出示例',exact:true}).click();assert.equal(/quantdash/i.test(await editor.inputValue()),false);await run.click();
   const link=drawer.getByRole('link',{name:/下载 .*\.xlsx/});await link.waitFor({timeout:180000});
   const pending=page.waitForEvent('download');await link.click();const download=await pending;
   const path=resolve(out,'mobile-'+download.suggestedFilename());await download.saveAs(path);
   const workbook=JSON.parse(execFileSync('python',['-c','import json,sys;from openpyxl import load_workbook;w=load_workbook(sys.argv[1]);rows=list(w["行情数据"].values);d=dict(list(w["数据说明"].values)[1:]);print(json.dumps({"sheets":w.sheetnames,"close":rows[1][rows[0].index("close")],"source":d["行情来源"]}))',path],{encoding:'utf8',windowsHide:true}));
   assert.deepEqual(workbook.sheets,['行情数据','数据说明']);assert.equal(workbook.close,101,'Excel must contain the independent SDK result, not the chart price 11');assert.match(workbook.source,/MarketLab SDK/);
  }
  await setKey('invalid-test-key');
  await page.getByText('行情密钥无效或已失效，请重新设置。',{exact:false}).first().waitFor({timeout:30000});
  await new Promise(resolve=>setTimeout(resolve,1700));const invalidCount=calls.filter(c=>c.key==='invalid-test-key').length;
  await new Promise(resolve=>setTimeout(resolve,2300));assert.equal(calls.filter(c=>c.key==='invalid-test-key').length,invalidCount,'401 must stop retries');
  await page.locator('header').getByRole('button',{name:'已设置行情密钥',exact:true}).click();await page.getByRole('button',{name:'清除当前 Key',exact:true}).click();
  await page.getByPlaceholder('粘贴您的 API 密钥').fill('');await page.getByRole('button',{name:'保存配置',exact:true}).click();await page.getByPlaceholder('粘贴您的 API 密钥').waitFor({state:'hidden'});
  assert.equal(await run.isDisabled(),true);const cleared=calls.length;await new Promise(resolve=>setTimeout(resolve,1700));assert.equal(calls.length,cleared);
  await page.reload({waitUntil:'domcontentloaded'});await editor.waitFor();assert.equal(await run.isDisabled(),true);assert.equal(calls.length,cleared);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false);
  assert.deepEqual(errors,[]);await page.screenshot({path:resolve(out,(base.includes('pages.dev')?'live-':'local-')+(mobile?'mobile':'desktop')+'.png'),fullPage:true});
  results.push({viewport:mobile?'mobile-emulation':'desktop',status:'passed',publicDataRequests:publicCalls.length,keyRequired:true,quotePoll:'one second without overlapping history',independentPythonQuery:true,unauthorizedStopsRetry:true,clearAndReloadRemovesKey:true,defaultKeyEnabled:true,optOutExecuted:!mobile});
  console.log(results.at(-1));await context.close();
 }
 await writeFile(resolve(out,base.includes('pages.dev')?'live-browser-check.json':'local-browser-check.json'),JSON.stringify({base,results,network:'mocked upstream',actualPhoneHardwareTested:false},null,2));
}catch(error){await writeFile(resolve(out,'failure.txt'),String(error.stack||error));throw error;}finally{await browser.close();}
