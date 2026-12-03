import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DockerExecutor } from './docker-executor.ts';
import { JobQueue } from './queue.ts';
const executor = new DockerExecutor();
await executor.initialize();
const canary = path.join(os.tmpdir(),'quantdash-host-canary-'+randomUUID()+'.csv');
await fs.writeFile(canary,'private\nhost-only-canary\n',{ mode:0o600 });
try {
  const run = (code: string) => executor.run({code,apiKey:''},AbortSignal.timeout(30000));
  const ok = await run('print("sandbox-ok")');
  assert.equal(ok.status,'success',ok.stdout.join('\n'));
  assert.ok(ok.stdout.includes('sandbox-ok'));
  const files = await run('import pandas as pd\ndf=pd.read_csv('+JSON.stringify(canary)+')');
  assert.equal(files.status,'error'); assert.ok(files.stdout.join('\n').includes('FileNotFoundError'));
  const network = await run('import requests\nrequests.get("http://169.254.169.254/latest/meta-data/", timeout=3)');
  assert.equal(network.status,'error');
  const queue = new JobQueue((input,signal)=>executor.run(input,signal));
  const jobs = ['alice','bravo','charlie'].map((owner)=>queue.submit(owner,{code:'import time\ntime.sleep(3)\nprint("done")',apiKey:''}));
  assert.equal(jobs[0].state,'running'); assert.equal(jobs[1].state,'running'); assert.equal(jobs[2].state,'queued');
  const start = Date.now();
  while (queue.stats().active || queue.stats().queued) {
    assert.ok(Date.now()-start < 60000,'Sandbox queue did not drain');
    await new Promise((r)=>setTimeout(r,250));
  }
  jobs.forEach((job,index)=>assert.equal(queue.get(['alice','bravo','charlie'][index],job.id).result?.status,'success'));
  await queue.shutdown();
  console.log('Linux sandbox checks passed: isolation, denied metadata access, 2 running + 1 queued, and cleanup.');
} finally { await fs.unlink(canary); }
