// Use the deployed Python/SDK/bootstrap with simulated upstream responses.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const manifest = JSON.parse(await readFile('deploy/browser-python-assets.json', 'utf8'));
const root = resolve(`public/python/${manifest.version}`);
const { loadPyodide } = await import(pathToFileURL(`${root}/pyodide.mjs`).href);
const output = [], requests = [];
let scenario = 'success';
const compact = (count = 60) => {
  // Reversed input checks that the script scores the latest candle after sorting.
  const rows = Array.from({ length: count }, (_, i) => ({
    timestamp: 1700000000000 + i * 86400000,
    open: 10 + i * 0.1, high: 10.2 + i * 0.1, low: 9.8 + i * 0.1,
    close: 10 + i * 0.1, volume: 1000 + i * 10,
  })).reverse();
  return Object.fromEntries(Object.keys(rows[0]).map(key => [key, rows.map(row => row[key])]));
};
globalThis.location = { origin: 'https://preview.example' };
globalThis.XMLHttpRequest = class {
  open(method, url, async) {
    assert.equal(method, 'POST');
    assert.equal(url, 'https://preview.example/api/browser-python/http');
    assert.equal(async, false);
  }
  setRequestHeader() {}
  send(body) {
    const request = JSON.parse(body);
    requests.push(request);
    assert.equal(request.headers['x-api-key'], 'test-browser-key');
    assert.equal(new URL(request.url).pathname, '/v1/klines');
    assert.equal(new URL(request.url).searchParams.get('adjust'), 'forward');
    const symbol = new URL(request.url).searchParams.get('symbol');
    const denied = scenario === 'unauthorized' || scenario === 'partial' && symbol === '000858.SZ';
    const invalid = scenario === 'invalid';
    const data = compact(scenario === 'short' ? 10 : 60);
    if (invalid) delete data.volume;
    this.status = 200;
    this.responseText = JSON.stringify({
      status: denied ? 401 : 200, url: request.url,
      headers: { 'content-type': 'application/json' },
      body: Buffer.from(JSON.stringify(denied
        ? { code: 'AUTHENTICATION_ERROR', message: 'invalid test key' }
        : { code: 0, data })).toString('base64'),
    });
  }
};

const py = await loadPyodide({ indexURL: root + '/', stdout: line => output.push(line), stderr: line => output.push(line) });
await py.loadPackage(manifest.packages);
for (const name of manifest.wheels) py.FS.writeFile('/tmp/' + name, await readFile(root + '/' + name));
const micropip = py.pyimport('micropip');
try {
  await micropip.install.callKwargs(manifest.wheels.map(name => 'emfs:/tmp/' + name), { deps: false });
} finally { micropip.destroy(); }
py.globals.set('_browser_api_key', 'test-browser-key');
py.globals.set('_browser_candles_json', '[]');
py.runPython(await readFile('src/workers/python-bootstrap.py', 'utf8'));

// Reproduce the original condition with a successful 60-candle response.
py.runPython(`
from quantdash import QuantDash
_raw = QuantDash(api_key="test-browser-key").klines.get("600519.SH", period="1d", count=60, adjust="forward")
assert isinstance(_raw, dict)
assert len(_raw["timestamp"]) == 60
assert len(_raw) < 20  # Original code rejects valid data here.
`);
const source = await readFile('examples/stock_screener.py', 'utf8');
const cases = [{ name: 'original rejects 60 real SDK rows as fewer than 20 fields', status: 'passed' }];
requests.length = 0; output.length = 0;
await py.runPythonAsync(source);
assert.equal(requests.length, 16);
const result = JSON.parse(py.runPython('_browser_result_json()'));
assert.equal(result.dataFrame.totalRows, 10);
assert.equal(result.dataFrame.columns.length, 7);
assert.ok(output.some(line => line.includes('成功 16 只')));
py.runPython(`
assert len(top_stocks) == 10
assert (top_stocks["最新收盘价"] == 15.9).all()
assert (top_stocks["涨跌幅(%)"] > 0).all()
assert top_stocks["综合得分"].between(0, 100).all()
`);
cases.push({ name: '16 symbols, chronological indicators, Top 10 and browser table', status: 'passed' });

scenario = 'partial'; output.length = 0;
py.runPython('top_stocks = screen_top_stocks(["600519.SH", "000858.SZ"], debug=False)');
assert.equal(JSON.parse(py.runPython('_browser_result_json()')).dataFrame.totalRows, 1);
assert.ok(output.some(line => line.includes('000858.SZ') && line.includes('AuthenticationError')));
cases.push({ name: 'partial failure remains visible with debug disabled', status: 'passed' });

for (const [mode, detail] of [
  ['unauthorized', 'AuthenticationError'], ['short', '实际返回 10 根'], ['invalid', '缺少字段：volume'],
]) {
  scenario = mode; output.length = 0;
  assert.throws(() => py.runPython('screen_top_stocks(["600519.SH"], debug=False)'), /没有可评分的标的/);
  assert.ok(output.some(line => line.includes(detail)), `${mode} must retain its specific cause`);
  cases.push({ name: `${mode}: specific cause and failed execution`, status: 'passed' });
}

const beforeMissingKey = requests.length;
py.runPython('os.environ["MARKETLAB_API_KEY"] = ""\nos.environ["QUANTDASH_API_KEY"] = ""');
assert.throws(() => py.runPython(source), /未读取到行情密钥/);
assert.equal(requests.length, beforeMissingKey);
cases.push({ name: 'missing/opted-out key stops before any network request', status: 'passed' });
const report = { runtime: manifest.version, network: 'mocked', cases };
await mkdir('outputs/stock-screener-20261022', { recursive: true });
await writeFile('outputs/stock-screener-20261022/wasm-check.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log('真实 WASM / SDK 验证通过；使用模拟行情，未验证真实密钥。');
