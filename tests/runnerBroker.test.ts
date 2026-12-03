import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
const python = process.env.PYTHON_EXECUTABLE || (process.platform === 'win32' ? 'python' : 'python3');

test('requests and the MarketLab-compatible httpx client use the stdio broker, with key redaction', async () => {
  const apiKey = 'test-credential-never-use-in-production';
  const code = [
    'import os, requests',
    'from marketlab import Client',
    'print(os.getenv("QUANTDASH_API_KEY"))',
    'print(requests.get("https://api.quantdash.net/v1/quotes", headers={"X-API-Key":os.getenv("QUANTDASH_API_KEY")}).json())',
    'qd = Client(api_key=os.getenv("MARKETLAB_API_KEY"))',
    'print(qd._client._client.get("https://api.quantdash.net/v1/quotes").json())',
  ].join('\n');
  const child = spawn(python,['python_sandbox/runner.py'],{
    env:{...process.env,QUANTDASH_NETWORK_BROKER:'stdio'},windowsHide:true,stdio:['pipe','pipe','pipe'] });
  let pending = '', stderr = '', final: any; const requests: any[] = [];
  const timer = setTimeout(()=>child.kill(),30000);
  child.stderr.on('data',(c)=>{ stderr+=c; });
  child.stdout.on('data',(c)=>{
    pending+=c.toString('utf8'); let newline:number;
    while((newline=pending.indexOf('\n'))!==-1) {
      const line=pending.slice(0,newline); pending=pending.slice(newline+1);
      const message=JSON.parse(line);
      if(message.type==='http') {
        requests.push(message.request);
        child.stdin.write(JSON.stringify({ id:message.id,response:{status:200,headers:{'content-type':'application/json'},
          body:Buffer.from('{"ok":true}').toString('base64'),url:message.request.url} })+'\n');
      } else final=message;
    }
  });
  child.stdin.write(JSON.stringify({code,apiKey})+'\n');
  const exit = await new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  clearTimeout(timer);
  assert.equal(exit,0,stderr); assert.equal(final.type,'result');
  assert.equal(final.result.status,'success',final.result.stdout.join('\n'));
  assert.equal(requests.length,2);
  assert.ok(!JSON.stringify(final).includes(apiKey));
  assert.ok(final.result.stdout.some((s:string)=>s.includes('已隐藏 API Key')));
});

test('preview columns, UTF-8 console bytes and line counts are bounded', () => {
  const code = 'import pandas as pd\nprint("测"*300000)\ndf=pd.DataFrame({str(i):[i] for i in range(150)})';
  const child=spawnSync(python,['python_sandbox/runner.py'],{input:JSON.stringify({code,apiKey:''}),encoding:'utf8',timeout:30000,windowsHide:true,maxBuffer:4*1024*1024});
  assert.equal(child.status,0,child.stderr); const result=JSON.parse(child.stdout);
  assert.equal(result.status,'success'); assert.equal(result.dataFrame.columns.length,100);
  assert.ok(Buffer.byteLength(result.stdout.join('\n')) < 530000);
  assert.ok(result.stdout.some((s:string)=>s.includes('已截断')));
});
