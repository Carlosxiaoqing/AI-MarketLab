import { randomUUID } from 'node:crypto';
import { HttpError, failure } from './common.ts';
export interface ExecutionResult {
  status: 'success' | 'error'; stdout: string[]; executionTimeMs: number;
  dataFrame?: { columns: string[]; rows: unknown[][]; totalRows: number };
}
export interface JobInput { code: string; apiKey: string }
interface Job {
  id: string; owner: string; state: 'queued' | 'running' | 'completed' | 'cancelled';
  createdAt: number; finishedAt?: number; input?: JobInput; result?: ExecutionResult; controller: AbortController;
}
export class JobQueue {
  private jobs = new Map<string, Job>();
  private waiting: string[] = [];
  private active = 0;
  private stopping = false;
  constructor(private run: (input: JobInput, signal: AbortSignal) => Promise<ExecutionResult>,
    private options = { concurrency: 2, queueSize: 20, retentionMs: 5 * 60000, maxResults: 20 }) {}
  private prune() {
    const completed = [...this.jobs.values()].filter((j) => j.finishedAt !== undefined).sort((a, b) => a.finishedAt! - b.finishedAt!);
    completed.forEach((j, i) => {
      if (j.finishedAt! + this.options.retentionMs <= Date.now() || i < completed.length - this.options.maxResults) this.jobs.delete(j.id);
    });
  }
  submit(owner: string, input: JobInput) {
    this.prune();
    if (this.stopping) throw new HttpError(503, '运行服务正在维护，请稍后重试。');
    if ([...this.jobs.values()].some((j) => j.owner === owner && ['running', 'queued'].includes(j.state)))
      throw new HttpError(409, '此账户已有任务，请等待完成或先取消。');
    if (this.active >= this.options.concurrency && this.waiting.length >= this.options.queueSize)
      throw new HttpError(429, '运行队列已满，请稍后重试。');
    const job: Job = { id: randomUUID(), owner, state: 'queued', createdAt: Date.now(), input, controller: new AbortController() };
    this.jobs.set(job.id, job); this.waiting.push(job.id); this.pump();
    return this.get(owner, job.id);
  }
  current(owner: string) {
    this.expireQueued();
    const job = [...this.jobs.values()].find((j) => j.owner === owner && ['queued','running'].includes(j.state));
    return job ? this.get(owner, job.id) : null;
  }
  get(owner: string, id: string) {
    this.prune(); const job = this.jobs.get(id);
    if (!job || job.owner !== owner) throw new HttpError(404, '任务不存在或已过期。');
    return { id: job.id, state: job.state, position: job.state === 'queued' ? this.waiting.indexOf(id) + 1 : 0,
      createdAt: job.createdAt, result: job.result };
  }
  cancel(owner: string, id: string) {
    const job = this.jobs.get(id);
    if (!job || job.owner !== owner) throw new HttpError(404, '任务不存在或已过期。');
    if (job.state === 'queued') {
      this.waiting = this.waiting.filter((value) => value !== id);
      job.state = 'cancelled'; job.input = undefined; job.finishedAt = Date.now();
    } else if (job.state === 'running') job.controller.abort();
    return { cancelled: true };
  }
  expireQueued() {
    for (const id of [...this.waiting]) {
      const job = this.jobs.get(id)!;
      if (Date.now() - job.createdAt > 60000) {
        this.waiting = this.waiting.filter((v) => v !== id);
        job.input = undefined; job.state = 'completed'; job.finishedAt = Date.now();
        job.result = failure('排队超过 60 秒，请稍后重新提交。');
      }
    }
    this.prune();
  }
  stats() { return { active: this.active, queued: this.waiting.length, concurrency: this.options.concurrency, accepting: !this.stopping }; }
  async shutdown() {
    this.stopping = true;
    for (const job of this.jobs.values()) {
      if (job.state === 'queued') this.cancel(job.owner, job.id);
      if (job.state === 'running') job.controller.abort();
    }
    while (this.active) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  private pump() {
    this.expireQueued();
    while (!this.stopping && this.active < this.options.concurrency && this.waiting.length) {
      const id = this.waiting.shift()!, job = this.jobs.get(id)!;
      const input = job.input!; job.input = undefined; job.state = 'running'; this.active++;
      void this.run(input, job.controller.signal).then((result) => { job.result = result; })
        .catch(() => { job.result = failure('隔离执行环境异常，本次任务未完成。'); })
        .finally(() => {
          job.state = job.controller.signal.aborted ? 'cancelled' : 'completed';
          job.finishedAt = Date.now(); this.active--; this.prune(); this.pump();
        });
    }
  }
}
