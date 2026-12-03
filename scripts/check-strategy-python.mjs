import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateStrategyPython } from '../src/services/strategyPythonService.ts';
import { STRATEGY_DEFINITIONS } from '../src/data/strategyDefinitions.ts';
import { executeBacktestStrategy } from '../src/utils/strategyEngine.ts';

const manifest = JSON.parse(await readFile('deploy/browser-python-assets.json', 'utf8'));
const root = resolve(`public/python/${manifest.version}`);
const { loadPyodide } = await import(pathToFileURL(`${root}/pyodide.mjs`).href);
const logs = [], requests = [];
const stock = { symbol: '600519.SH', name: 'Test', market: 'CN' };
const bars = Array.from({ length: 180 }, (_, i) => {
  const close = [40,41,80,81,120,121].includes(i) ? 70 : 100 + 12*Math.sin(i/5) + 4*Math.cos(i/11);
  return { date: new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10), timestamp: Date.UTC(2024,0,i+1),
    open:close, high:close+1, low:close-1, close, volume:100, amount:100*close, dataOrigin:'market' };
});
const compact = Object.fromEntries(['timestamp','open','high','low','close','volume','amount'].map(k => [k, bars.map(b => b[k])]));
let deny = false;
globalThis.location = { origin: 'https://audit.example' };
globalThis.XMLHttpRequest = class {
  open(method,url,async) { assert.equal(method,'POST'); assert.equal(url,'https://audit.example/api/browser-python/http'); assert.equal(async,false); }
  setRequestHeader() {}
  send(body) {
    const request=JSON.parse(body), url=new URL(request.url); requests.push(url.pathname);
    assert.ok(['/v1/klines','/v1/instruments'].includes(url.pathname));
    if(url.pathname==='/v1/klines') { assert.equal(url.searchParams.get('period'),'1d'); assert.equal(url.searchParams.get('count'),'180'); assert.equal(url.searchParams.get('adjust'),'forward'); }
    this.status=200;
    this.responseText=JSON.stringify({status:deny ? 403 : 200,url:request.url,headers:{'content-type':'application/json'},
      body:Buffer.from(JSON.stringify(deny ? {code:'PERMISSION_DENIED',message:'test permission denied'} : {code:0,data:url.pathname==='/v1/klines'?compact:[]})).toString('base64')});
  }
};
const py=await loadPyodide({indexURL:root+'/',stdout:line=>logs.push(line),stderr:line=>logs.push(line)});
await py.loadPackage(manifest.packages);
for(const name of manifest.wheels) py.FS.writeFile('/tmp/'+name,await readFile(root+'/'+name));
const micropip=py.pyimport('micropip');
await micropip.install.callKwargs(manifest.wheels.map(n=>'emfs:/tmp/'+n),{deps:false}); micropip.destroy();
py.globals.set('_browser_api_key','audit-placeholder'); py.globals.set('_browser_candles_json','[]');
py.runPython(await readFile('src/workers/python-bootstrap.py','utf8'));
const results=[];
for(const definition of STRATEGY_DEFINITIONS) {
  const before=requests.length;
  await py.runPythonAsync(generateStrategyPython(definition.id,stock,'1d',180));
  const actual=JSON.parse(py.runPython('json.dumps(summary, allow_nan=False)'));
  const expected=executeBacktestStrategy(definition.id,bars,stock);
  for(const [key,value] of Object.entries(expected.summary)) {
    if(value===null) assert.equal(actual[key],null,key);
    else assert.ok(Math.abs(actual[key]-value)<1e-8,definition.id+': '+key);
  }
  results.push({strategy:definition.id,status:'passed',orders:actual.totalOrders,requests:requests.slice(before)});
}
deny = true;
const beforeDenied = requests.length;
await assert.rejects(() => py.runPythonAsync(generateStrategyPython('dual_ma',stock,'1d',180)), /403|permission denied|PermissionDenied/i);
assert.equal(requests.length, beforeDenied + 1, 'denied adjustment must not fall back to unadjusted data');
deny = false;
const splitBars=Array.from({length:60},(_,i)=>({date:new Date(Date.UTC(2024,0,i+1)).toISOString().slice(0,10),
  open:i<45?100:50,close:i<45?100:50,high:i<45?101:51,low:i<45?99:49,volume:100,amount:10000,dataOrigin:'market'}));
const split=executeBacktestStrategy('value_dca',splitBars,stock);
const report={runtime:manifest.version,network:'mocked',scope:'Full generated daily strategy code with bundled SDK and Pyodide, compared to TypeScript on identical bars. No real key or upstream acceptance.',
  permissionDenied:'passed: error retained, no fallback',results,rawInputLimitation:{event:'hypothetical 2-for-1 split, price 100 to 50, no economic loss before costs',reportedBenchmarkReturnPct:split.summary.benchmarkReturnPct,reportedStrategyReturnPct:split.summary.strategyReturnPct},
  sampleWindows:STRATEGY_DEFINITIONS.map(d=>{const r=executeBacktestStrategy(d.id,bars,stock);return {strategy:d.id,firstDate:r.dates[0],lastDate:r.dates.at(-1)};})};
await writeFile('outputs/strategy-fix-20261025/wasm-check.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
