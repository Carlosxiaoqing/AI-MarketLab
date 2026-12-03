export const redactKnownKey = (value: string, key = '') => key ? value.replaceAll(key, '[KEY]') : value;
export const DOWNLOAD_LIMITS = { count: 10, totalBytes: 10 * 1024 * 1024 };
interface BrowserFS {
  readdir(path: string): string[];
  stat(path: string): { size: number; mode: number };
  isFile(mode: number): boolean;
  readFile(path: string): Uint8Array;
}
export function collectBrowserFiles(fs: BrowserFS, key = '') {
  const files: { name: string; bytes: Uint8Array }[] = [], warnings: string[] = [];
  let totalBytes = 0, omitted = 0;
  const skip = (name: string, reason: string) => {
    omitted++;
    if (warnings.length < 8) warnings.push(redactKnownKey('未提供下载：' + name.slice(0, 120) + '（' + reason + '）。', key));
  };
  for (const name of fs.readdir('/work').sort()) {
    if (name === '.' || name === '..') continue;
    try {
      const path = '/work/' + name, stat = fs.stat(path);
      if (!fs.isFile(stat.mode)) continue;
      if (!/^[^/\\\x00-\x1f]{1,200}\.(xlsx|csv|txt|json|png)$/i.test(name)) { skip(name, '仅支持 xlsx、csv、txt、json、png，文件名最长 200 字符'); continue; }
      if (files.length >= DOWNLOAD_LIMITS.count) { skip(name, '最多提供 10 个文件'); continue; }
      if (!Number.isFinite(stat.size) || stat.size < 0 || stat.size + totalBytes > DOWNLOAD_LIMITS.totalBytes) {
        skip(name, '可下载文件合计最多 10 MiB'); continue;
      }
      const content = fs.readFile(path);
      if (!(content instanceof Uint8Array) || content.byteLength + totalBytes > DOWNLOAD_LIMITS.totalBytes) {
        skip(name, '文件大小超过下载限制或内容无法读取'); continue;
      }
      const bytes = new Uint8Array(content);
      files.push({ name, bytes }); totalBytes += bytes.byteLength;
    } catch { skip(name, '文件无法读取'); }
  }
  if (omitted > warnings.length) warnings.push('另有 ' + (omitted - warnings.length) + ' 个文件未提供下载。');
  return { files, warnings };
}

export function describePythonError(text: string): string {
  if (/AuthenticationError|(?:HTTPError|HTTPStatusError)[^\n]*401/.test(text)) return '行情密钥未通过认证，请检查密钥是否有效。';
  if (/PermissionDeniedError|(?:HTTPError|HTTPStatusError)[^\n]*403/.test(text)) return '行情接口拒绝访问，请检查密钥权限和接口范围。';
  if (/RateLimitError|(?:HTTPError|HTTPStatusError)[^\n]*429/.test(text)) return '行情请求频率受限，请稍后重试或查看当前套餐支持范围。';
  if (/(?:ReadTimeout|ConnectTimeout|TimeoutException)/.test(text)) return '行情请求超时，请检查网络后重试。';
  if (/ModuleNotFoundError|ImportError: No module/.test(text)) return '浏览器环境未加载该软件包：先查看“可选扩展依赖”并勾选对应依赖；若未列出，请改用已提供的依赖。';
  if (/SyntaxError|IndentationError/.test(text)) return '代码存在语法或缩进错误，请根据下方报错位置检查。';
  return '';
}

/** Offer AI code help only for recognizable Python exceptions, not API or browser-runtime failures. */
export function isLikelyUserCodeError(errorCode: string | undefined, text: string): boolean {
  if (errorCode !== 'python_error' || !text.includes('Traceback (most recent call last):')) return false;
  if (/AuthenticationError|PermissionDeniedError|RateLimitError|HTTPError|HTTPStatusError|ConnectionError|ConnectError|ReadTimeout|ConnectTimeout|TimeoutException|ModuleNotFoundError|ImportError|quota|rate limit|行情缺少字段|样本数据长度不足|行情包含重复时间|图表还没有行情|当前图表不是完整 OHLC|\b401\b|\b403\b|\b429\b/i.test(text)) return false;
  return /\b(SyntaxError|IndentationError|NameError|TypeError|ValueError|AttributeError|KeyError|IndexError|ZeroDivisionError|UnboundLocalError|AssertionError)\b/.test(text);
}

const ENVIRONMENT_ERROR_CODES = new Set([
  'load_timeout',
  'initialization_error',
  'environment_error',
  'start_error',
  'unsupported',
  'run_timeout',
  'stopped',
  'invalid_result',
]);

/** 把运行失败的具体原因提炼成一句可直接展示的说明，避免页面只显示「运行失败」。 */
export function executionFailureSummary(result: { status?: string; errorCode?: string; stdout?: string[]; warnings?: string[] } | null | undefined): string {
  if (!result || result.status !== 'error') return '';
  const firstLine = (result.stdout || []).map((line) => line.trim()).find(Boolean) || '';
  if (result.errorCode && ENVIRONMENT_ERROR_CODES.has(result.errorCode) && firstLine) return firstLine;
  const hint = (result.warnings || []).map((line) => line.trim()).find(Boolean);
  if (hint) return hint;
  if (firstLine && !firstLine.includes('Traceback (most recent call last):')) return firstLine;
  return '运行出错，请查看下方报错信息。';
}
