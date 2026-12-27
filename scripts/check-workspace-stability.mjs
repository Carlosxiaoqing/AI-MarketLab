// Self-contained browser checks. All network is intercepted, including quote,
// unusual-activity, and worker responses. Never accesses a live API or real Key.
import assert from 'node:assert/strict';
import { build } from 'vite';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

process.env.VITE_WEB_PREVIEW = 'true';
const bundle = await build({ logLevel: 'error', build: { write: false } });
const files = new Map(bundle.output.map(asset => ['/' + asset.fileName, asset.code || asset.source]));
const logo = await readFile(new URL('../public/mark.svg', import.meta.url));
const base = 'http://127.0.0.1:8779';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const fixture = (intraday) => {
  const points = Array.from({length: intraday ? 3 : 90}, (_, i) => ({
    timestamp: intraday ? Date.UTC(2026, 0, 6, 1, 30 + i) : Date.UTC(2025, 9, 9 + i),
    open: 100, close: intraday ? 100 + i : 100, low: 99, high: 104, volume: 100, amount: 10000
  }));
  return Object.fromEntries(Object.keys(points[0]).map(k => [k, points.map(p => p[k])]));
};

async function check(width) {
  const context = await browser.newContext({ viewport:{width, height:820}, reducedMotion:'reduce', serviceWorkers:'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  const errors = [], requests = [];
  let sameDay = true;
  let release, markSeen, markDone;
  const delayed = new Promise(resolve => { release = resolve; });
  const firstSeen = new Promise(resolve => { markSeen = resolve; });
  const firstDone = new Promise(resolve => { markDone = resolve; });
  page.on('pageerror', err => errors.push(err.message));
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (url.origin !== base) return route.abort();
    if (path === '/mark.svg') return route.fulfill({body:logo, contentType:'image/svg+xml'});
    if (path === '/api/market/http') {
      const target = new URL(request.postDataJSON().url);
      const symbol = target.searchParams.get('symbols');
      const slow = symbol?.includes('600036') && target.pathname === '/v1/instruments';
      if (slow) { markSeen(); await delayed; }
      requests.push(target.pathname);
      let data;
      if (target.pathname === '/v1/quotes') data = [{
        symbol:target.searchParams.get('symbols'), last_price:102, prev_close:100, open:100,
        high:102, low:99, amount:10000, volume:100, timestamp:Date.UTC(2026,0,sameDay ? 6 : 7,2)
      }];
      else if (target.pathname === '/v1/instruments') data = [{name:slow ? '慢响应' : symbol?.includes('600000') ? '新标的' : '测试标的'}];
      else data = fixture(target.pathname.endsWith('/intraday'));
      await route.fulfill({json:{ status:200, headers:{'content-type':'application/json'}, url:target.href,
        body:Buffer.from(JSON.stringify({code:0,data})).toString('base64') }});
      if (slow) markDone();
      return;
    }
    if (path.startsWith('/api/')) return route.fulfill({json:{}});
    if (path.includes('python.worker')) return route.fulfill({ contentType:'application/javascript',
      body:'onmessage = ({data}) => { postMessage({type:"running"}); if(data.code !== "long") postMessage({type:"result", result:{status:"success",stdout:["模拟执行完成"],dataFrame:{columns:["a"],rows:[[1]],totalRows:1}}}); };' });
    const body = files.get(path === '/' ? '/index.html' : path);
    return body ? route.fulfill({ body, contentType: path === '/' ? 'text/html; charset=utf-8' :
      path.endsWith('.css') ? 'text/css' : 'application/javascript; charset=utf-8' }) : route.abort();
  });

  const button = (name, scope = page) => scope.getByRole('button', {name,exact:true});
  const position = locator => locator.evaluate(el => {
    const box = el.getBoundingClientRect();
    return [Math.round(box.left), Math.round(box.top + scrollY), Math.round(box.width), Math.round(box.height)];
  });
  const fit = async title => {
    const overflow = await page.evaluate(() => [...document.querySelectorAll('html, .py-editor, .py-editor-actions, .market-actions, .backtest-switch, [role=dialog]')]
      .filter(el => el.scrollWidth > el.clientWidth+1).map(el => [el.className, el.clientWidth, el.scrollWidth]));
    assert.deepEqual(overflow, [], title + ' at ' + width);
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/qa-'+title+'-'+width+'.png'});
  };
  await page.goto(base);
  const nav = page.getByRole('navigation',{name:'主要功能'});
  const python = button('查看 Python');
  const before = await position(python);
  await button('运行示例').click();
  assert.deepEqual(await position(python), before, 'demo controls moved at ' + width);
  await page.locator('article').first().getByRole('button',{name:'查看回测与交易明细'}).click();
  const dialog = page.getByRole('dialog',{name:'策略教学回测'});
  const send = button('载入 Python 编辑器', dialog);
  const first = await position(send);
  const source = button('Python 源码',dialog);
  const top = await position(source);
  await source.click();
  await dialog.getByLabel('策略 Python 源码').waitFor();
  assert.deepEqual(await position(send), first, 'footer moved at ' + width);
  await dialog.getByRole('button',{name:/成交明细/}).click();
  await fit('backtest');
  await button('收益曲线与指标',dialog).click();
  await dialog.getByRole('button',{name:/双均线金叉死叉/}).click();
  assert.deepEqual(await position(source), top, 'tabs moved at ' + width);
  await page.keyboard.press('Escape');
  await button('AI + Python',nav).click();
  const editor = page.getByLabel('Python 代码编辑器');
  const run = button('运行代码');
  const initial = await position(run);
  await editor.fill('print(1)');
  assert.deepEqual(await position(run), initial);
  await run.click();
  await page.getByText('模拟执行完成',{exact:true}).waitFor();
  await button('数据表格（1 行）').click();
  assert(await button('复制控制台输出').isDisabled());
  await fit('python');
  await editor.fill('long');
  await page.getByText(/代码已修改/).waitFor();
  await run.click();
  await button('停止运行').waitFor();
  await button('策略练习',nav).click();
  await page.locator('article').first().getByRole('button',{name:'载入 Python 源码'}).click();
  await run.waitFor();
  assert.match(await editor.inputValue(),/START = /);
  assert.equal(await page.locator('.py-output').count(),0);
  await button('行情数据',nav).click();
  const chart = page.locator('#market-chart');
  assert(await button('导出CSV',chart).isDisabled());
  const stock = page.getByTitle('搜索或切换股票');
  await stock.click();
  const input = page.getByLabel('搜索股票代码、名称或拼音');
  await input.fill('不存在的名称');
  await input.press('Enter');
  assert(await input.isVisible());
  await input.press('Escape');
  assert(await stock.evaluate(el=>document.activeElement === el));
  await button('设置行情 Key',page.locator('header')).click();
  await page.getByPlaceholder('粘贴 API Key').fill('test-qa-placeholder');
  await button('验证并保存').click();
  await button('导出CSV',chart).evaluate(el=>el.blur());
  await page.waitForFunction(()=>!document.querySelector('.market-actions button[title="导出数据为 CSV 表格"]').disabled);
  const refresh = button('刷新',chart), refreshPos = await position(refresh);
  for (const option of ['折线','布林带','RSI','仅成交量','MACD','蜡烛图','均线(MA)']) {
    const toggle = button(option,chart);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'),'true');
    assert.deepEqual(await position(refresh), refreshPos, 'chart option moved controls at ' + width);
  }
  await fit('candles');
  const calls = requests.length;
  await button('日k').press('ArrowLeft');
  assert.equal(requests.length, calls);
  await button('分时',chart).click();
  await chart.getByText(/昨收平盘线: 100/).waitFor();
  await chart.getByText(/2026-01-06 09:32/).waitFor();
  assert.match(await chart.innerText(),/\+2\.00 \(\+2\.00%\)/);
  assert.doesNotMatch(await chart.innerText(),/VWAP/);
  assert(await button('策略回测',chart).isDisabled());
  const axis = await chart.locator('svg text').allTextContents();
  assert(axis.includes('102.20') && axis.includes('97.80'), axis.join(' '));
  assert.deepEqual(await position(refresh), refreshPos, 'chart controls moved at ' + width);
  const change = chart.getByText('+2.00 (+2.00%)',{exact:true});
  const color = await change.evaluate(el => getComputedStyle(el).color);
  const csvPos = await position(button('导出CSV',chart));
  await button('A股红涨',chart).click();
  assert.notEqual(await change.evaluate(el => getComputedStyle(el).color), color);
  assert.deepEqual(await position(button('导出CSV',chart)), csvPos);
  await button('国际绿涨',chart).click();
  const plot = chart.locator('svg.cursor-crosshair');
  await plot.scrollIntoViewIfNeeded();
  assert(await plot.evaluate(el=>el.getBoundingClientRect().right <= innerWidth));
  await fit('market');
  await chart.getByTitle('全屏看板').click();
  await page.keyboard.press('Escape');
  await chart.getByTitle('全屏看板').waitFor();
  sameDay = false;
  await refresh.click();
  await chart.getByText(/首个分钟价参考/).waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'),button('导出CSV',chart).click()]);
  const csv = await readFile(await download.path(),'utf8');
  assert.match(csv,/源单位/);
  assert(csv.endsWith('09:32,102,,100,10000,,'),csv);
  await button('查看异动空间').click();
  await page.getByRole('heading',{name:'测试标的'}).waitFor();
  await fit('unusual');
  const unusual = page.locator('#unusual-search');
  await unusual.fill('600036');
  await unusual.press('Enter');
  await button('正在计算…').waitFor();
  await firstSeen;
  await unusual.fill('600000');
  await unusual.press('Enter');
  await page.getByRole('heading',{name:'新标的'}).waitFor();
  release();
  await firstDone;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert(await page.getByRole('heading',{name:'新标的'}).isVisible());
  assert.deepEqual(errors,[]);
  await context.close();
  console.log(width,'px / stable actions, Python, search, intraday, CSV, unusual: OK');
}

try {
  for (const width of [1280, 960, 390, 320]) {
    const timer = setTimeout(() => { throw new Error('Workspace check timed out at ' + width); }, 30000);
    try { await check(width); } finally { clearTimeout(timer); }
  }
} finally {
  await browser.close();
}
