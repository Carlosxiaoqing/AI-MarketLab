import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const base = process.env.BROWSER_TEST_URL || 'http://127.0.0.1:8788';
const out = resolve('outputs/strategy-fix-20261025');
await mkdir(out, { recursive:true });
let browser;
for (const channel of ['chrome','msedge']) { try { browser = await chromium.launch({ channel, headless:true }); break; } catch {} }
if (!browser) throw new Error('Chrome or Edge required');
const results=[];
try {
 for (const mobile of [false,true]) {
  const context=await browser.newContext({ viewport:mobile?{width:393,height:852}:{width:1440,height:1000},isMobile:mobile,hasTouch:mobile });
  await context.addInitScript(() => localStorage.setItem('marketlab_quickstart_dismissed','true'));
  const page=await context.newPage(), errors=[], calls=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await context.route('**/api/**',async route=>{
   const request=route.request(),path=new URL(request.url()).pathname;
   if(path==='/api/config') return route.fulfill({json:{}});
   if(path==='/api/diagnostics') return route.fulfill({json:{ok:true}});
   if(path==='/api/market/http') {
    const target=new URL(request.postDataJSON().url); calls.push(target.pathname);
    const rows=Array.from({length:120},(_,i)=>({timestamp:Date.UTC(2024,0,i+1),open:100,close:100,high:101,low:99,volume:100,amount:10000}));
    const compact=Object.fromEntries(Object.keys(rows[0]).map(k=>[k,rows.map(r=>r[k])]));
    const data=target.pathname==='/v1/quotes'?(target.searchParams.get('symbols')||'').split(',').map(symbol=>({symbol,last_price:100,prev_close:99,open:100,high:101,low:99,volume:100,amount:10000,timestamp:Date.UTC(2024,3,29)})):compact;
    return route.fulfill({json:{status:200,url:target.href,headers:{'content-type':'application/json'},body:Buffer.from(JSON.stringify({code:0,data})).toString('base64')}});
   }
   return route.fulfill({status:503,body:'Unexpected API request in strategy UI test'});
  });
  await page.goto(base,{waitUntil:'domcontentloaded'});
  const cards=page.locator('article'); await cards.first().waitFor();
  assert.equal(await cards.count(),5);
  let commonRange;
  const checkCard=async index=>{
   const card=cards.nth(index),title=await card.locator('h4').innerText();
   const cardReturn=parseFloat(await card.locator('.font-mono').first().innerText());
   await card.getByRole('button',{name:'查看回测与交易明细',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'策略教学回测'});
   await dialog.getByRole('heading',{name:title,exact:true}).waitFor();
   assert.match(await dialog.innerText(),/演示数据（非真实行情）/);
   assert.doesNotMatch(await dialog.innerText(),/数据不足/);
   const modalReturn=parseFloat(await dialog.locator('.text-xl.font-mono').first().innerText());
   assert.ok(Math.abs(cardReturn-modalReturn)<=0.051,'card and modal returns must agree after rounding');
   await dialog.locator('summary').click();
   const text=await dialog.innerText(); assert.match(text,/样本 240 根/);
   const range=text.match(/统计区间 (.*?)；预热/)[1];
   commonRange??=range; assert.equal(range,commonRange);
   if(index===0) await page.screenshot({path:resolve(out,(base.includes('pages.dev')?'live-':'local-')+(mobile?'mobile':'desktop')+'.png'),fullPage:true});
   await dialog.getByRole('button',{name:'关闭回测',exact:true}).click();
  };
  for(let i=0;i<5;i++) await checkCard(i);
  console.log(mobile?'Mobile teaching checks passed':'Desktop teaching checks passed');
  assert.equal(calls.length,0,'teaching cards and detail must not query authenticated market data');
  await cards.first().getByRole('button',{name:'载入 Python 源码',exact:true}).click();
  const editor=page.getByRole('textbox',{name:'Python 代码编辑器'});
  await page.locator('header').getByRole('button',{name:'设置行情 Key',exact:true}).click();
  await page.getByPlaceholder('粘贴 API Key').fill('strategy-ui-placeholder');
  await page.getByRole('button',{name:'验证并保存',exact:true}).click();
  await page.getByPlaceholder('粘贴 API Key').waitFor({state:'hidden'});
  await editor.waitFor();
  assert.match(await editor.inputValue(), /adjust="forward"/);
  assert.match(await editor.inputValue(), /START = 35/);

  await page.getByRole('navigation',{name:'主要功能'}).getByRole('button',{name:'行情数据',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#market-chart')?.textContent.includes('QuantDash API'));
  await page.getByRole('button',{name:'策略回测',exact:true}).click();
  const marketDialog=page.getByRole('dialog',{name:'策略教学回测'});
  await marketDialog.waitFor(); assert.match(await marketDialog.innerText(),/真实行情/);
  await marketDialog.locator('summary').click(); assert.match(await marketDialog.innerText(),/样本 120 根/);
  assert.match(await marketDialog.innerText(),/跨除权日期的结果可能失真/);
  await marketDialog.getByRole('button',{name:'关闭回测',exact:true}).click();
  await page.getByRole('navigation',{name:'主要功能'}).getByRole('button',{name:'策略练习',exact:true}).click();
  await checkCard(0);
  assert.deepEqual(errors,[]);
  results.push({viewport:mobile?'mobile-emulation':'desktop',teachingWithoutKey:'all five passed',cardAndModalMatch:true,sharedWindow:commonRange,pythonForwardAdjustment:true,marketSourcePreserved:true,teachingUnaffectedByMarket:true});
  await context.close();
 }
 await writeFile(resolve(out,base.includes('pages.dev')?'live-ui-check.json':'local-ui-check.json'),JSON.stringify({base,network:'mocked upstream',results},null,2));
 console.log(JSON.stringify(results,null,2));
} finally { await browser.close(); }


