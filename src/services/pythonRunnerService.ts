export interface PythonExecutionResult {
  stdout: string[]; status: 'success' | 'error'; executionTimeMs: number;
  dataFrame?: { columns: string[]; rows: unknown[][]; totalRows: number };
}
export interface ExecutionSession { user: string | null; csrf?: string }
export interface PythonJob {
  id: string; state: 'queued' | 'running' | 'completed' | 'cancelled'; position: number;
  result?: PythonExecutionResult;
}
export interface RunOptions { signal?: AbortSignal; onProgress?: (job: Pick<PythonJob,'state'|'position'>) => void }
let session: ExecutionSession = { user: null };
async function request(url: string, method = 'GET', body?: unknown, signal?: AbortSignal) {
  const response = await fetch(url, { method, credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-QuantDash-Client': 'web', ...(session.csrf ? { 'X-CSRF-Token': session.csrf } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000) });
  const data = await response.json();
  if (response.status === 401 && !url.endsWith('/login')) {
    session = { user:null }; window.dispatchEvent(new Event('quantdash:session-expired'));
  }
  if (!response.ok) throw new Error(Array.isArray(data.stdout) ? data.stdout.join('\n') : '运行服务暂不可用。');
  return data;
}
export async function getExecutionSession(): Promise<ExecutionSession> {
  session = await request('/api/auth/session'); return session;
}
export async function loginExecution(username: string, password: string): Promise<ExecutionSession> {
  session = await request('/api/auth/login','POST',{ username, password }); return session;
}
export async function logoutExecution() {
  await request('/api/auth/logout','POST',{}); session = { user: null };
}
export async function currentPythonJob(): Promise<PythonJob | null> {
  return (await request('/api/jobs/current')).job;
}
export async function cancelPythonJob(id: string) { await request('/api/jobs/' + encodeURIComponent(id), 'DELETE'); }
async function pause(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('任务已取消。');
  await new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new Error('任务已取消。')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort',abort); resolve(); },1000);
    signal?.addEventListener('abort',abort,{ once:true });
  });
}
export async function watchPythonJob(id: string, options: RunOptions = {}): Promise<PythonExecutionResult> {
  const startedAt = performance.now(); let finished = false;
  try {
    while (performance.now() - startedAt < 260000) {
      const job: PythonJob = await request('/api/jobs/' + encodeURIComponent(id), 'GET', undefined, options.signal);
      options.onProgress?.(job);
      if (job.state === 'cancelled') { finished = true; throw new Error('任务已取消。'); }
      if (job.state === 'completed') {
        finished = true;
        if (!job.result || !Array.isArray(job.result.stdout)) throw new Error('任务没有有效结果。');
        return job.result;
      }
      await pause(options.signal);
    }
    throw new Error('任务等待超时，请稍后重新提交。');
  } catch (error) {
    return { status: 'error', stdout: [error instanceof Error ? error.message : '运行失败。'], executionTimeMs: Math.round(performance.now() - startedAt) };
  } finally {
    if (!finished) await cancelPythonJob(id).catch(() => {});
  }
}
/** Submit the exact editor code. The server owns the bounded, per-user queue. */
export async function executePythonSnippet(code: string, apiKey = '', options: RunOptions = {}): Promise<PythonExecutionResult> {
  try {
    const job: PythonJob = await request('/api/jobs','POST',{ code, apiKey },options.signal);
    options.onProgress?.(job);
    return await watchPythonJob(job.id,options);
  } catch (error) {
    return { status: 'error', stdout: [error instanceof Error ? error.message : '无法连接运行服务。'], executionTimeMs: 0 };
  }
}
