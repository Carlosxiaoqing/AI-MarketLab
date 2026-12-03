import manifest from '../../deploy/browser-python-assets.json';
import bootstrap from './python-bootstrap.py?raw';
import { collectBrowserFiles, redactKnownKey, describePythonError } from '../services/browserResultUtils';

const scope = globalThis as any;
const send = scope.postMessage.bind(scope);
const progress = (message: string) => send({ type: 'progress', message });
scope.onmessage = async ({ data }: MessageEvent) => {
  scope.onmessage = null;
  let py: any;
  let started = performance.now();
  const lines: string[] = [];
  let characters = 0, truncated = false;
  const emit = (line: string) => {
    if (characters >= 256000 || lines.length >= 4000) { if (!truncated) { lines.push('[输出已截断]'); truncated = true; } return; }
    const text = redactKnownKey(String(line), data.apiKey || '').slice(0, 256000 - characters); characters += text.length + 1; lines.push(text);
  };
  try {
    const indexURL = new URL('/python/' + manifest.version + '/', scope.location.href).href;
    progress('正在下载或读取缓存中的 Python 运行环境…');
    const { loadPyodide } = await import(/* @vite-ignore */ indexURL + 'pyodide.mjs');
    py = await loadPyodide({ indexURL, stdout: emit, stderr: emit });
    progress('Python 已就绪，正在加载数据分析依赖…');
    await py.loadPackage(manifest.packages, { messageCallback: () => {}, errorCallback: emit });
    progress('正在安装行情 SDK 与 Excel 支持，首次运行可能稍慢…');
    const micropip = py.pyimport('micropip');
    try { await micropip.install.callKwargs(manifest.wheels.map(name => indexURL + name), { deps: false }); } finally { micropip.destroy(); }
    const packageGroups = manifest.packageGroups || {};
    const preparedPackageGroups = new Set<string>((manifest as { preparedPackageGroups?: string[] }).preparedPackageGroups || []);
    const requestedPackageGroups: unknown[] = Array.isArray(data.optionalPackageGroups) ? data.optionalPackageGroups : [];
    const optionalPackages = [...new Set(requestedPackageGroups
      .filter((group: unknown): group is keyof typeof packageGroups => typeof group === 'string' && Object.hasOwn(packageGroups, group) && preparedPackageGroups.has(group))
      .flatMap(group => packageGroups[group]))];
    if (optionalPackages.length) {
      progress('正在准备你选择的扩展依赖，首次使用会额外下载文件…');
      await py.loadPackage(optionalPackages, { messageCallback: () => {}, errorCallback: emit });
    }
    py.globals.set('_browser_api_key', data.apiKey || '');
    py.globals.set('_browser_candles_json', JSON.stringify(data.candles || []));
    py.globals.set('_browser_market_context_json', JSON.stringify(data.marketContext || {}));
    py.runPython(bootstrap);
    py.FS.mkdir('/work'); py.FS.chdir('/work');
    lines.length = 0; characters = 0; truncated = false;
    send({ type: 'running' }); started = performance.now();
    let status = 'success', errorHint = '';
    try { const result = await py.runPythonAsync(data.code, { filename: '<browser-editor>' }); result?.destroy?.(); }
    catch (e) { status = 'error'; errorHint = describePythonError(String(e)); emit(String(e)); }
    const serialized = py.runPython('_browser_result_json()');
    const result = { ...JSON.parse(serialized), stdout: lines, status, errorCode: status === 'error' ? 'python_error' : 'none', executionTimeMs: Math.round(performance.now() - started) };
    const { files, warnings } = collectBrowserFiles(py.FS, data.apiKey || '');
    result.files = files; result.warnings = errorHint ? [errorHint, ...warnings] : warnings;
    send({ type: 'result', result }, files.map(file => file.bytes.buffer));
  } catch (e) {
    const message = redactKnownKey(String(e), data.apiKey || '').slice(0, 4000);
    send({ type: 'result', result: { status: 'error', errorCode: 'initialization_error', stdout: ['Python 环境加载失败，请检查网络后重试。', message], executionTimeMs: Math.round(performance.now() - started) } });
  } finally { py = null; scope.close(); }
};
