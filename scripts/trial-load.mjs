// Web/API latency probe. Sandbox concurrency is checked separately.
import { performance } from 'node:perf_hooks';
const base = new URL(process.argv[2] || 'http://127.0.0.1:3000');
if (!['127.0.0.1','localhost','[::1]'].includes(base.hostname) && !process.argv.includes('--allow-remote'))
  throw new Error('远程压测需显式传入 --allow-remote，并确认目标属于您。');
const latencies = []; let failures = 0;
const until = performance.now() + 20000;
await Promise.all(Array.from({ length:20 },async (_, index) => {
  while (performance.now() < until) {
    const start = performance.now();
    try {
      const r = await fetch(new URL(index % 3 ? '/api/quote/q=sh600519' : '/',base),{ signal:AbortSignal.timeout(10000) });
      await r.arrayBuffer(); if (!r.ok) failures++;
    } catch { failures++; }
    latencies.push(performance.now()-start);
    await new Promise((resolve) => setTimeout(resolve,1000));
  }
}));
latencies.sort((a,b)=>a-b);
console.log(JSON.stringify({ clients:20, requests:latencies.length, failures,
  p95Ms:Math.round(latencies[Math.max(0,Math.ceil(latencies.length*0.95)-1)] || 0) },null,2));
process.exitCode = failures ? 1 : 0;
