import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { brokerFetch } from './broker.ts';
import { failure } from './common.ts';
import type { JobInput, ExecutionResult } from './queue.ts';
const execFileAsync = promisify(execFile);
const IMAGE = 'quantdash-python:trial';
const TIMEOUT = 180000;
export function sandboxArgs(name: string) {
  return ['run', '--interactive', '--pull=never', '--name', name, '--label', 'quantdash.managed=true',
    '--log-driver=none', '--runtime=runsc', '--network=none', '--read-only', '--user=65532:65532', '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true', '--pids-limit=32', '--cpus=0.75', '--memory=768m', '--memory-swap=768m',
    '--ulimit=nofile=128:128', '--ulimit=core=0:0',
    '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m,uid=65532,gid=65532', '--workdir=/tmp',
    '--env=PYTHONUNBUFFERED=1', '--env=PYTHONDONTWRITEBYTECODE=1', '--env=QUANTDASH_NETWORK_BROKER=stdio',
    '--env=OPENBLAS_NUM_THREADS=1', '--env=OMP_NUM_THREADS=1', '--env=MKL_NUM_THREADS=1',
    IMAGE];
}
function validResult(value: unknown): value is ExecutionResult {
  const r = value as ExecutionResult;
  if (!r || !['success', 'error'].includes(r.status) || !Array.isArray(r.stdout)
    || r.stdout.length > 2001 || r.stdout.some((s) => typeof s !== 'string') || Buffer.byteLength(r.stdout.join('\n')) > 530000) return false;
  if (r.dataFrame && (!Array.isArray(r.dataFrame.columns) || r.dataFrame.columns.length > 100
    || r.dataFrame.columns.some((s) => typeof s !== 'string' || s.length > 2000)
    || !Array.isArray(r.dataFrame.rows) || r.dataFrame.rows.length > 5000
    || r.dataFrame.rows.some((row) => !Array.isArray(row) || row.length !== r.dataFrame!.columns.length
      || row.some((cell) => cell !== null && !(typeof cell === 'string' && cell.length <= 2000)
        && !(typeof cell === 'number' && Number.isFinite(cell)) && typeof cell !== 'boolean'))
    || !Number.isSafeInteger(r.dataFrame.totalRows) || r.dataFrame.totalRows < r.dataFrame.rows.length)) return false;
  return true;
}
export class DockerExecutor {
  healthy = false;
  private activeNames = new Set<string>();
  private async command(args: string[]) {
    return execFileAsync('docker', args, { timeout: 10000, maxBuffer: 256 * 1024, windowsHide: true });
  }
  async initialize() {
    const { stdout } = await this.command(['info', '--format', '{{json .Runtimes}}']);
    if (!JSON.parse(stdout).runsc) throw new Error('gVisor runsc runtime is required');
    await this.command(['image', 'inspect', IMAGE]);
    await this.reapOrphans();
    this.healthy = true;
  }
  async reapOrphans() {
    const { stdout } = await this.command(['ps', '-aq', '--filter', 'label=quantdash.managed=true']);
    for (const id of stdout.trim().split(/\s+/).filter(Boolean)) {
      const { stdout: name } = await this.command(['inspect', '--format', '{{.Name}}', id]);
      if (!this.activeNames.has(name.trim().replace(/^\//, ''))) await this.command(['rm', '--force', id]);
    }
  }
  async run(input: JobInput, signal: AbortSignal): Promise<ExecutionResult> {
    if (!this.healthy || signal.aborted) return failure('隔离运行服务不可用或任务已取消。');
    const localAbort = new AbortController(), runSignal = AbortSignal.any([signal, localAbort.signal]);
    const name = 'qd-job-' + randomUUID(), started = Date.now();
    this.activeNames.add(name);
    let output: ExecutionResult | undefined;
    let reason = '', bytes = 0, pending = '', requests = 0, networkBytes = 0;
    const decoder = new StringDecoder('utf8');
    const child = spawn('docker', sandboxArgs(name), { stdio: ['pipe','pipe','pipe'], windowsHide: true });
    const stop = (message: string) => { reason ||= message; localAbort.abort(); child.kill('SIGKILL'); };
    const abort = () => stop('任务已取消。');
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    const timer = setTimeout(() => stop('运行超过 180 秒，已终止。'), TIMEOUT);
    let chain = Promise.resolve();
    child.stdin.on('error', () => {});
    child.stderr.on('data', () => {}); // Infrastructure diagnostics never reach user output.
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 8 * 1024 * 1024) return stop('运行结果超过 8 MB 限制。');
      pending += decoder.write(chunk);
      let newline: number;
      while ((newline = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, newline); pending = pending.slice(newline + 1);
        chain = chain.then(async () => {
          if (reason) return;
          let message: any;
          try { message = JSON.parse(line); } catch { return stop('运行结果格式错误。'); }
          if (message.type === 'result' && !output && validResult(message.result)) {
            const r = message.result as ExecutionResult;
            output = { status:r.status,stdout:r.stdout,executionTimeMs:0,
              ...(r.dataFrame ? { dataFrame:{columns:r.dataFrame.columns,rows:r.dataFrame.rows,totalRows:r.dataFrame.totalRows} } : {}) };
            if (Buffer.byteLength(JSON.stringify(output)) > 4*1024*1024) stop('结果超过 4 MB 限制。');
            return;
          }
          if (message.type !== 'http' || output || !Number.isSafeInteger(message.id) || message.id < 1 || message.id > 20 || ++requests > 20) return stop('运行协议或网络请求额度超限。');
          try {
            const reply = await brokerFetch(message.request, runSignal);
            networkBytes += Buffer.byteLength(reply.body, 'base64');
            if (networkBytes > 16 * 1024 * 1024) return stop('本次任务网络读取量超过 16 MB。');
            child.stdin.write(JSON.stringify({ id: message.id, response: reply }) + '\n');
          } catch {
            child.stdin.write(JSON.stringify({ id: message.id, error: '请求未通过网络策略或行情接口暂不可用。仅支持 QuantDash 行情读取接口。' }) + '\n');
          }
        }).catch(() => stop('运行协议异常。'));
      }
    });
    const closed = new Promise<number | null>((resolve) => {
      child.once('error', () => { reason ||= '无法启动隔离执行环境。'; resolve(null); });
      child.once('close', (code) => resolve(code));
    });
    child.stdin.write(JSON.stringify(input) + '\n');
    try {
      const exit = await closed;
      await chain;
      return reason ? failure(reason) : exit === 0 && output ? { ...output, executionTimeMs: Date.now() - started }
        : failure('隔离任务异常退出，可能超过内存、进程或临时磁盘限制。');
    } finally {
      clearTimeout(timer); signal.removeEventListener('abort', abort);
      // Kill the whole container, including descendants. Never free a slot while cleanup is uncertain.
      try { await this.command(['rm', '--force', name]); }
      catch (error) {
        const stderr = String((error as { stderr?: string }).stderr || '');
        if (!/No such container/.test(stderr) || reason) { this.healthy = false; console.error(JSON.stringify({ event: 'sandbox_cleanup_failed', container: name })); }
      }
      this.activeNames.delete(name);
    }
  }
}
