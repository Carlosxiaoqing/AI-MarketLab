// Real WebAssembly smoke test (Node hosts the same runtime). Browser UI testing is separate.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { generateBrowserSnippet } = await import('../src/services/browserSnippetService.ts');
const manifest = JSON.parse(await readFile('deploy/browser-python-assets.json', 'utf8'));
const root = resolve(`public/python/${manifest.version}`);
const { loadPyodide } = await import(pathToFileURL(`${root}/pyodide.mjs`).href);
const output = [];
const requests = [];
process.on('uncaughtException', error => { console.error(String(error)); process.exitCode = 1; });
globalThis.location = { origin: 'https://preview.example' };
globalThis.XMLHttpRequest = class {
  open(method, url, async) { assert.equal(method, 'POST'); assert.equal(url, 'https://preview.example/api/browser-python/http'); assert.equal(async, false); }
  setRequestHeader() {}
  send(body) {
    const request = JSON.parse(body); requests.push(request);
    assert.equal(request.headers['x-api-key'] || request.headers['X-API-Key'], 'test-browser-key');
    this.status = 200;
    this.responseText = JSON.stringify({ status: 200, url: request.url, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ code: 0, data: { timestamp: [1792636200000, 1792639800000], open: [10,11], high:[12,13],low:[9,10],close:[11,12],volume:[100,200] } })).toString('base64') });
  }
};
const py = await loadPyodide({ indexURL: root + '/', stdout: line => output.push(line), stderr: line => output.push(line) });
await py.loadPackage(manifest.packages);
for (const name of manifest.wheels) py.FS.writeFile('/tmp/' + name, await readFile(root + '/' + name));
const micropip = py.pyimport('micropip');
await micropip.install.callKwargs(manifest.wheels.map(name => 'emfs:/tmp/' + name), { deps: false });
micropip.destroy();
py.globals.set('_browser_api_key', 'test-browser-key');
py.globals.set('_browser_candles_json', JSON.stringify([{date:'2026-10-19',open:10,high:12,low:9,close:11,volume:100},{date:'2026-10-20',open:11,high:13,low:10,close:12,volume:200}]));
py.runPython(await readFile('src/workers/python-bootstrap.py', 'utf8'));
py.FS.mkdir('/work'); py.FS.chdir('/work');
await py.runPythonAsync(`
import pandas as pd
import numpy as np
print("你好，浏览器 Python！")
df = pd.DataFrame(candles)
assert df.close.mean() == 11.5
assert np.arange(10).sum() == 45
df.to_excel("行情分析.xlsx", index=False)
import requests
r = requests.get("https://api.quantdash.net/v1/klines", headers={"X-API-Key": "test-browser-key"})
assert r.json()["data"]["close"][-1] == 12
import httpx
with httpx.Client() as c:
    assert c.get("https://api.quantdash.net/v1/klines", headers={"X-API-Key":"test-browser-key"}).status_code == 200
from quantdash import QuantDash
qd = QuantDash(api_key="test-browser-key")
sdk_df = qd.klines.get("600519.SH", period="1d", count=2, adjust="none", to_dataframe=True)
assert len(sdk_df) == 2
print("SDK、requests、httpx、NumPy、pandas 与 Excel 检查通过。")
`);
assert.ok(output.some(line => line.includes('你好')));
console.log('SDK network paths:', requests.map(request => new URL(request.url).pathname).join(', '));
assert.ok(requests.length >= 3);
assert.ok(requests.some(request => new URL(request.url).searchParams.get('adjust') === 'none'));
for (const request of requests) assert.ok(['/v1/klines', '/v1/klines/ex-factors', '/v1/instruments'].includes(new URL(request.url).pathname));
const result = JSON.parse(py.runPython('_browser_result_json()'));
assert.equal(result.dataFrame.totalRows, 2);
assert.ok(py.FS.stat('/work/行情分析.xlsx').size > 1000);
assert.equal(py.FS.readFile('/work/行情分析.xlsx')[0], 0x50);
assert.throws(() => py.runPython('raise ValueError("测试异常")'), /测试异常/);
py.runPython('df = pd.DataFrame({"x": [float("nan"), float("inf")], "y": ["<script>", "中文"]})');
assert.equal(JSON.parse(py.runPython('_browser_result_json()')).dataFrame.rows.length, 2);
console.log(output.join('\n'));
console.log('真实 WASM 运行验收通过；网络使用测试响应，未验证真实行情密钥，也未模拟手机硬件。');

const examples = [];
for (const interval of ['1d','timeline','120m']) for (const excel of [false,true]) {
  const before = requests.length;
  await py.runPythonAsync(generateBrowserSnippet(excel,{symbol:'600519.SH',stockName:'Test',interval}));
  assert.ok(requests.length > before, 'each example must independently query the authenticated API');
  const last = new URL(requests.at(-1).url);
  assert.equal(last.pathname, interval === 'timeline' ? '/v1/klines/intraday' : '/v1/klines');
  assert.equal(last.searchParams.get('period'), interval === '120m' ? '60m' : interval === 'timeline' ? '1m' : '1d');
  if (excel) {
    const workbook = JSON.parse(py.runPython(`import openpyxl, json\n_w = openpyxl.load_workbook(_filename)\njson.dumps({'sheets':_w.sheetnames,'metadata':dict(list(_w['数据说明'].values)[1:])})`));
    assert.deepEqual(workbook.sheets,['行情数据','数据说明']);
    assert.match(workbook.metadata['行情来源'],/MarketLab SDK/);
    assert.match(workbook.metadata['范围说明'],/不读取页面图表/);
  }
  examples.push({interval,excel,status:'passed'});
}
const beforeMissingKey = requests.length;
py.runPython('os.environ["QUANTDASH_API_KEY"] = ""');
assert.throws(()=>py.runPython(generateBrowserSnippet()),/QuantDash 行情 API Key/);
assert.equal(requests.length,beforeMissingKey);
await mkdir('outputs/marketlab-rebrand-20261022',{recursive:true});
await writeFile('outputs/marketlab-rebrand-20261022/wasm-check.json',JSON.stringify({runtime:manifest.version,network:'mocked',examples,missingKeyPreflight:'passed'},null,2));
console.log('Authenticated SDK/Excel examples passed in actual WASM (mocked upstream).');
