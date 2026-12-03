import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { JobQueue } from '../backend/queue.ts';
import { HttpError, RateLimiter, ByteBudget } from '../backend/common.ts';
import { marketTarget } from '../backend/market.ts';
import { brokerFetch, isPublicIPv4, validateBrokerRequest } from '../backend/broker.ts';
import { sandboxArgs } from '../backend/docker-executor.ts';
import { Auth, hashPassword } from '../backend/auth.ts';
import { createApp, loadConfig } from '../server.ts';
const flush = () => new Promise((resolve) => setTimeout(resolve,10));
const ok = { status:'success' as const, stdout:['ok'], executionTimeMs:1 };

test('two execution slots, bounded FIFO, one outstanding per account, ownership and cancellation', async () => {
  const finish = new Map<string, () => void>(); let active = 0, peak = 0;
  const queue = new JobQueue((input,signal) => new Promise((resolve) => {
    peak = Math.max(peak,++active);
    const complete = () => { active--; resolve(ok); };
    finish.set(input.code,complete); signal.addEventListener('abort',complete,{ once:true });
  }), { concurrency:2,queueSize:1,retentionMs:60000,maxResults:20 });
  const a = queue.submit('alice',{ code:'a',apiKey:'secret-a' });
  const b = queue.submit('bravo',{ code:'b',apiKey:'secret-b' });
  const c = queue.submit('charlie',{ code:'c',apiKey:'secret-c' });
  assert.equal(a.state,'running'); assert.equal(b.state,'running');
  assert.equal(c.state,'queued'); assert.equal(c.position,1);
  assert.throws(() => queue.submit('alice',{ code:'d',apiKey:'' }), (e:HttpError) => e.status === 409);
  assert.throws(() => queue.submit('delta',{ code:'d',apiKey:'' }), (e:HttpError) => e.status === 429);
  assert.throws(() => queue.get('bravo',a.id), (e:HttpError) => e.status === 404);
  queue.cancel('charlie',c.id); assert.equal(queue.get('charlie',c.id).state,'cancelled');
  const d = queue.submit('delta',{ code:'d',apiKey:'' });
  finish.get('a')!(); await flush();
  assert.equal(queue.get('delta',d.id).state,'running');
  assert.equal(peak,2);
  queue.cancel('bravo',b.id); finish.get('d')!(); await flush();
  assert.equal(queue.stats().active,0); await queue.shutdown();
});

test('expired queued work is discarded and does not expose submitted secrets', async () => {
  let release!: (v:typeof ok) => void;
  const queue = new JobQueue(() => new Promise((resolve) => { release = resolve; }),
    { concurrency:1,queueSize:2,retentionMs:300000,maxResults:20 });
  queue.submit('alice',{ code:'wait',apiKey:'' });
  const queued = queue.submit('bravo',{ code:'print(secret)',apiKey:'credential-never-returned' });
  const original = Date.now, now = original();
  try { Date.now = () => now + 61000; queue.expireQueued(); } finally { Date.now = original; }
  const result = queue.get('bravo',queued.id);
  assert.equal(result.state,'completed');
  assert.equal(result.result!.status,'error');
  assert.ok(!JSON.stringify(result).includes('credential-never-returned'));
  release(ok); await flush(); await queue.shutdown();
});

test('rate limiter bounds state without evicting active limits', () => {
  const limit = new RateLimiter(2,1000,2);
  assert.equal(limit.take('a',0),true); assert.equal(limit.take('a',1),true);
  assert.equal(limit.take('a',2),false); assert.equal(limit.take('b',2),true);
  assert.equal(limit.take('c',3),false); assert.equal(limit.take('c',1001),true);
});

test('sandbox has gVisor, no network or host mounts, and hard resource bounds', () => {
  const args = sandboxArgs('qd-job-test');
  for (const flag of ['--runtime=runsc','--network=none','--read-only','--user=65532:65532',
    '--cap-drop=ALL','--pids-limit=32','--cpus=0.75','--memory=768m','--memory-swap=768m','--log-driver=none'])
    assert.ok(args.includes(flag),flag);
  assert.ok(!args.some((s) => s === '-v' || s.startsWith('--volume') || s.startsWith('--mount') || s.includes('docker.sock')));
});

test('broker refuses metadata, private DNS destinations, alternate hosts, redirects and write endpoints', () => {
  for (const address of ['127.0.0.1','10.1.2.3','169.254.169.254','100.100.100.200','172.17.0.1','192.168.1.1','::1'])
    assert.equal(isPublicIPv4(address),false,address);
  assert.equal(isPublicIPv4('8.8.8.8'),true);
  for (const url of ['http://api.quantdash.net/v1/quotes','https://127.0.0.1/v1/quotes',
    'https://api.quantdash.net.evil.test/v1/quotes','https://user@api.quantdash.net/v1/quotes',
    'https://api.quantdash.net/v1/orders','https://api.quantdash.net/v1/quotes#x'])
    assert.throws(() => validateBrokerRequest({ method:'GET',url }),url);
  assert.throws(() => validateBrokerRequest({ method:'POST',url:'https://api.quantdash.net/v1/klines' }));
  assert.equal(validateBrokerRequest({ method:'GET',url:'https://api.quantdash.net/v1/quotes?universes=CN_Stock' }).url.hostname,'api.quantdash.net');
});

test('market proxy accepts only exact routes and parameters', () => {
  const target = marketTarget('/api/minute/appstock/app/minute/query?code=sh600519');
  assert.equal(target.url.origin,'https://web.ifzq.gtimg.cn');
  for (const input of ['/api/minute/anything','/api/quote/q=sh600519?target=http://127.0.0.1',
    '/api/minute/appstock/app/minute/query?code=sh600519&url=http://127.0.0.1',
    '/api/minute/appstock/app/minute/query?code=sh600519&constructor=x',
    '/api/minute/appstock/app/minute/query?code=sh600519&code=sh600000'])
    assert.throws(() => marketTarget(input),input);
});

test('production startup refuses missing secrets and HTTP origins', () => {
  const previous = { ...process.env };
  try {
    process.env.NODE_ENV='production'; process.env.APP_ORIGIN='http://example.test'; delete process.env.SESSION_SECRET;
    assert.throws(loadConfig);
    process.env.APP_ORIGIN='https://example.test'; assert.throws(loadConfig);
  } finally { process.env = previous; }
});

test('HTTP auth, CSRF, job ownership, logout revocation, safe errors and 20-reader request coalescing', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'qd-auth-test-'));
  const usersFile = path.join(dir,'users.json'), password = 'test-password-only-not-a-real-secret';
  const users = await Promise.all(['alice','bravo'].map(async (username) => {
    const salt = randomBytes(16).toString('hex');
    return { username,salt,hash:await hashPassword(password,salt),revision:randomBytes(16).toString('hex') };
  }));
  await fs.writeFile(usersFile,JSON.stringify(users));
  const queue = new JobQueue(async () => ok);
  let upstream = 0, workerCalls = 0;
  const workerFetch = (async (input: any, init?: RequestInit) => {
    workerCalls++; const url = String(input), owner = (init!.headers as Record<string,string>)['X-Job-Owner'];
    try {
      let result: unknown;
      if (url.endsWith('/current')) result = { job:queue.current(owner) };
      else if (init?.method === 'POST') result = queue.submit(owner,JSON.parse(String(init.body)));
      else result = queue.get(owner,url.split('/').at(-1)!);
      return new Response(JSON.stringify(result),{ status:init?.method === 'POST' ? 202:200 });
    } catch (e) { return new Response(JSON.stringify({ stdout:[(e as Error).message] }),{ status:(e as HttpError).status }); }
  }) as typeof fetch;
  const marketFetch = (async () => {
    upstream++; await new Promise((r) => setTimeout(r,30));
    return new Response(JSON.stringify({ data:[] }));
  }) as typeof fetch;
  const app = createApp({ production:true, origin:'https://trial.example',secret:'s'.repeat(64),
    usersFile,workerUrl:'http://worker:7000',workerToken:'t'.repeat(64) },workerFetch,marketFetch);
  const server = app.listen(0,'127.0.0.1'); await new Promise<void>((r)=>server.once('listening',r));
  const base = 'http://127.0.0.1:' + (server.address() as { port:number }).port;
  const headers = { Origin:'https://trial.example','X-QuantDash-Client':'web','Content-Type':'application/json' };
  const login = async (username: string) => {
    const r = await fetch(base+'/api/auth/login',{ method:'POST',headers,body:JSON.stringify({ username,password }) });
    assert.equal(r.status,200);
    const cookie = r.headers.get('set-cookie')!;
    for (const flag of ['HttpOnly','Secure','SameSite=Strict']) assert.ok(cookie.includes(flag));
    return { cookie:cookie.split(';')[0], data:await r.json() };
  };
  try {
    const unauth = await fetch(base+'/api/jobs',{ method:'POST',headers,body:JSON.stringify({ code:'print(1)',apiKey:'' }) });
    assert.equal(unauth.status,401); assert.equal(workerCalls,0);
    const alice = await login('alice'), bravo = await login('bravo');
    const authHeaders = { ...headers,Cookie:alice.cookie,'X-CSRF-Token':alice.data.csrf };
    assert.equal((await fetch(base+'/api/jobs',{ method:'POST',headers:{...headers,Cookie:alice.cookie},body:'{}' })).status,403);
    assert.equal((await fetch(base+'/api/jobs',{ method:'POST',headers:{...authHeaders,Origin:'https://evil.test'},body:'{}' })).status,403);
    assert.equal(workerCalls,0);
    const submitted = await fetch(base+'/api/jobs',{ method:'POST',headers:authHeaders,body:JSON.stringify({ code:'print(1)',apiKey:'private-user-key' }) });
    assert.equal(submitted.status,202); const job = await submitted.json();
    assert.ok(!JSON.stringify(job).includes('private-user-key'));
    const other = await fetch(base+'/api/jobs/'+job.id,{ headers:{ Cookie:bravo.cookie } });
    assert.equal(other.status,404);
    const forged = await fetch(base+'/api/auth/session',{ headers:{ Cookie:alice.cookie+'changed' } });
    assert.equal((await forged.json()).user,null);
    const config = await fetch(base+'/api/config');
    assert.ok(!JSON.stringify(await config.json()).includes('s'.repeat(64)));
    assert.ok(config.headers.get('content-security-policy')?.includes("script-src 'self';"));
    const readers = await Promise.all(Array.from({ length:20 },()=>fetch(base+'/api/minute/appstock/app/minute/query?code=sh600519')));
    assert.ok(readers.every((r)=>r.ok)); await Promise.all(readers.map((r)=>r.text())); assert.equal(upstream,1);
    assert.equal((await fetch(base+'/api/auth/logout',{ method:'POST',headers:authHeaders,body:'{}' })).status,200);
    const loggedOut = await fetch(base+'/api/auth/session',{ headers:{ Cookie:alice.cookie } });
    assert.equal((await loggedOut.json()).user,null);
    const restartedAuth = new Auth({production:true,origin:'https://trial.example',secret:'s'.repeat(64),usersFile});
    assert.equal(await restartedAuth.session({headers:{cookie:alice.cookie}} as any),null,'logout must survive restart');
    users[0].revision = randomBytes(16).toString('hex');
    await fs.writeFile(usersFile,JSON.stringify(users));
    const renewed = await login('alice');
    assert.equal((await fetch(base+'/api/jobs/'+job.id,{headers:{Cookie:renewed.cookie}})).status,404,'reset accounts must not inherit old job results');
  } finally {
    await queue.shutdown(); await new Promise<void>((r)=>server.close(()=>r()));
    await fs.rm(dir,{ recursive:true,force:true });
  }
});

test('DNS pinning rejects a private answer before opening a connection, and redirects never trigger another request', async () => {
  let calls = 0;
  const request = { method:'GET',url:'https://api.quantdash.net/v1/quotes' };
  await assert.rejects(() => brokerFetch(request,AbortSignal.timeout(1000), {
    lookup:(async () => [{ address:'127.0.0.1',family:4 }]) as any,
    request:(() => { calls++; throw new Error('must not connect'); }) as any,
  }));
  assert.equal(calls,0);
  const { Readable, PassThrough } = await import('node:stream');
  await assert.rejects(() => brokerFetch(request,AbortSignal.timeout(1000), {
    lookup:(async () => [{ address:'8.8.8.8',family:4 }]) as any,
    request:((_url:unknown,options:any,callback:any) => {
      calls++; assert.equal(options.family,4);
      // Verify the TLS request is pinned to the checked address.
      options.lookup('api.quantdash.net',{},(error:unknown,address:string)=>{ assert.equal(error,null);assert.equal(address,'8.8.8.8'); });
      const socket = new PassThrough();
      socket.once('finish',() => {
        const response = Readable.from([Buffer.from('redirect')]) as any;
        response.statusCode=302; response.headers={ location:'http://169.254.169.254/' };
        callback(response);
      });
      return socket;
    }) as any,
  }));
  assert.equal(calls,1);
});

test('generated code does not embed credentials or untrusted search text as Python syntax', async () => {
  const { generateSnippet } = await import('../src/services/codeSnippetService.ts');
  const code = generateSnippet({ symbol:'600519.SH',stockName:'x"\nprint("injected")\\..',interval:'1d',apiKey:'credential-should-not-be-in-source',tab:'sdk' });
  assert.ok(!code.includes('credential-should-not-be-in-source'));
  assert.ok(!code.includes('\nprint("injected")'));
  assert.match(generateSnippet({ symbol:'";import os',stockName:'x',interval:'1d',tab:'sdk' }),/raise ValueError/);
});

test('byte budget remains closed after an oversized chunk until its window resets', () => {
  const budget = new ByteBudget(10,1000);
  assert.equal(budget.take(4,0),true);
  assert.equal(budget.take(8,1),false);
  assert.equal(budget.take(0,2),false);
  assert.equal(budget.take(1,1001),true);
});