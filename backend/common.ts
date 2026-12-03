import type { Response } from 'express';
import { Buffer } from 'node:buffer';
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function failure(message: string) {
  return { status: 'error' as const, stdout: [message], executionTimeMs: 0 };
}
export function sendError(res: Response, error: unknown) {
  res.status(error instanceof HttpError ? error.status : 503)
    .json(failure(error instanceof HttpError ? error.message : '服务暂不可用，请稍后重试。'));
}
export async function readBounded(response: globalThis.Response, maxBytes: number, onChunk?: (bytes: number) => void): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader(), chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      onChunk?.(value.byteLength);
      if (size > maxBytes) throw new HttpError(502, '上游响应超过大小限制。');
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size);
  } finally { await reader.cancel().catch(() => {}); }
}
/** Bounded limiter: do not evict live buckets to admit new keys. */
export class RateLimiter {
  private buckets = new Map<string, { count: number; reset: number }>();
  constructor(private max: number, private windowMs: number, private maxKeys = 10000) {}
  take(key: string, now = Date.now()): boolean {
    for (const [k, bucket] of this.buckets) if (bucket.reset <= now) this.buckets.delete(k);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= this.maxKeys) return false;
      bucket = { count: 0, reset: now + this.windowMs }; this.buckets.set(key, bucket);
    }
    return ++bucket.count <= this.max;
  }
}

/** Byte budget is shared by the service and also counts the chunk that crosses the limit. */
export class ByteBudget {
  private used = 0;
  private until = 0;
  constructor(private max: number, private windowMs = 86400000) {}
  take(bytes: number, now = Date.now()) {
    if (now >= this.until) { this.used = 0; this.until = now + this.windowMs; }
    this.used += bytes;
    return this.used <= this.max;
  }
}
