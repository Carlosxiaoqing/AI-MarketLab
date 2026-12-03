import type { PythonExecutionResult } from './pythonRunnerService';
import type { BrowserMarketContext } from './browserMarketSnapshot';
import { redactKnownKey } from './browserResultUtils';
import { recordPythonDiagnostic } from './browserDiagnostics';
import manifest from '../../deploy/browser-python-assets.json';

const LOAD_TIMEOUT_MS = 300000;
const RUN_TIMEOUT_MS = 180000;

let pythonAssetsPrefetchStarted = false;
/** 进入工作台时预取同域 Python 环境文件，降低首次运行因下载过慢而超时的概率。 */
export function prefetchBrowserPythonAssets() {
  if (pythonAssetsPrefetchStarted || typeof fetch === 'undefined' || typeof window === 'undefined') return;
  pythonAssetsPrefetchStarted = true;
  const base = new URL('/python/' + (manifest as { version: string }).version + '/', window.location.href).href;
  const files = ((manifest as { files?: { name?: string }[] }).files || []).map(file => file.name).filter((name): name is string => !!name);
  for (const name of files) {
    void fetch(base + name, { cache: 'force-cache', credentials: 'same-origin' }).catch(() => {});
  }
}

export interface BrowserPythonResult extends PythonExecutionResult {
  files?: { name: string; bytes: Uint8Array }[];
  warnings?: string[];
  initializationTimeMs?: number;
  errorCode?: string;
}
interface BrowserRunOptions {
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
  candles?: unknown[];
  marketContext?: BrowserMarketContext;
  redactionKey?: string;
  optionalPackageGroups?: string[];
}
const errorCodes = new Set(['none', 'python_error', 'initialization_error', 'load_timeout', 'run_timeout', 'stopped', 'unsupported', 'environment_error', 'invalid_result', 'start_error']);
/** Every run owns a fresh worker. Stop, completion and timeout release it. */
export async function executeBrowserPython(code: string, apiKey = '', options: BrowserRunOptions = {}): Promise<BrowserPythonResult> {
  const started = performance.now();
  const keyToRedact = options.redactionKey || apiKey;
  let runningAt: number | null = null;
  const error = (message: string, errorCode: string): BrowserPythonResult =>
    ({ status: 'error', stdout: [message], executionTimeMs: 0, errorCode });
  const conclude = (result: BrowserPythonResult) => {
    const now = performance.now();
    result.initializationTimeMs = Math.round((runningAt ?? now) - started);
    result.executionTimeMs = runningAt === null ? 0 : Math.round(now - runningAt);
    const errorCode = result.status === 'success' ? 'none' : errorCodes.has(result.errorCode || '') ? result.errorCode! : 'python_error';
    result.errorCode = errorCode;
    result.stdout = result.stdout.map(line => redactKnownKey(line, keyToRedact));
    if (result.warnings) result.warnings = result.warnings.slice(0, 20).filter(line => typeof line === 'string').map(line => redactKnownKey(line, keyToRedact).slice(0, 500));
    recordPythonDiagnostic({ outcome: errorCode === 'stopped' ? 'cancelled' : result.status, phase: runningAt === null ? 'initialization' : 'execution',
      durationMs: now - started, initializationMs: result.initializationTimeMs, errorCode });
    return result;
  };
  if (options.signal?.aborted) return conclude(error('任务已停止。', 'stopped'));
  if (new TextEncoder().encode(code).length > 65536) return conclude(error('代码超过 64 KB，请缩短后再试。', 'start_error'));
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return conclude(error('此浏览器不支持 Python 运行环境，请更新浏览器。', 'unsupported'));
  let worker: Worker;
  try { worker = new Worker(new URL('../workers/python.worker.ts', import.meta.url), { type: 'module' }); }
  catch { return conclude(error('无法启动 Python，请刷新页面或更新浏览器。', 'start_error')); }
  return new Promise(resolve => {
    let finished = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (result: BrowserPythonResult) => {
      if (finished) return;
      finished = true; clearTimeout(timer); worker.terminate(); options.signal?.removeEventListener('abort', abort); resolve(conclude(result));
    };
    const abort = () => finish(error('任务已停止，浏览器运行环境已释放。', 'stopped'));
    const deadline = (ms: number, message: string, code: string) => {
      clearTimeout(timer); timer = setTimeout(() => finish(error(message, code)), ms);
    };
    deadline(LOAD_TIMEOUT_MS, 'Python 环境加载超时，请检查网络后重试。', 'load_timeout');
    options.signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = () => finish(error('Python 运行环境异常或设备内存不足，请减少数据量后重试。', 'environment_error'));
    worker.onmessageerror = () => finish(error('Python 返回的数据无法读取。', 'invalid_result'));
    worker.onmessage = ({ data }) => {
      if (data?.type === 'progress' && typeof data.message === 'string') options.onProgress?.(redactKnownKey(data.message, keyToRedact).slice(0, 200));
      if (data?.type === 'running' && runningAt === null) {
        runningAt = performance.now(); deadline(RUN_TIMEOUT_MS, '运行超过 3 分钟，已停止并释放环境。', 'run_timeout'); options.onProgress?.('正在浏览器中运行 Python…');
      }
      if (data?.type === 'result') {
        const r = data.result;
        if (!r || !['success', 'error'].includes(r.status) || !Array.isArray(r.stdout) || r.stdout.length > 4001
          || r.stdout.some((line: unknown) => typeof line !== 'string') || r.stdout.join('\n').length > 270000)
          return finish(error('Python 输出超过限制或格式错误。', 'invalid_result'));
        if (!Array.isArray(r.warnings)) delete r.warnings;
        // Worker messages are untrusted: Python can call its own worker's Web APIs.
        if (r.dataFrame) {
          const frame = r.dataFrame;
          if (!Array.isArray(frame.columns) || frame.columns.length > 40 || !Array.isArray(frame.rows) || frame.rows.length > 500
            || frame.columns.some((v: unknown) => typeof v !== 'string') || frame.rows.some((row: unknown) => !Array.isArray(row) || row.length > 40
              || row.some((v: unknown) => v !== null && !['string', 'number', 'boolean'].includes(typeof v)))) delete r.dataFrame;
          else {
            frame.columns = frame.columns.map((v: string) => redactKnownKey(v, keyToRedact).slice(0, 200));
            frame.rows = frame.rows.map((row: unknown[]) => row.map(v => typeof v === 'string' ? redactKnownKey(v, keyToRedact).slice(0, 200) : v));
            if (!Number.isSafeInteger(frame.totalRows) || frame.totalRows < frame.rows.length) frame.totalRows = frame.rows.length;
          }
        }
        if (r.files && (!Array.isArray(r.files) || r.files.length > 10 || r.files.some((f: any) => !f || typeof f.name !== 'string' || !/^[^/\\\x00-\x1f]{1,200}\.(xlsx|csv|txt|json|png)$/i.test(f.name) || !(f.bytes instanceof Uint8Array))
          || r.files.reduce((n: number, f: any) => n + f.bytes.byteLength, 0) > 10 * 1024 * 1024)) {
          delete r.files; r.warnings = [...(r.warnings || []), '返回的文件超出下载限制或格式不正确，已省略。'];
        }
        finish(r);
      }
    };
    worker.postMessage({ code, apiKey, candles: options.candles || [], marketContext: options.marketContext || {}, optionalPackageGroups: options.optionalPackageGroups || [] });
  });
}
