// Run the real Pages bundle with the private Worker and a local SQLite Durable
// Object. Replace *every* outbound network operation with an in-process stub.
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const pass=randomBytes(24).toString('hex');
let verification, sent=0;
const [{text}] = (await build({entryPoints:['deploy/recap-worker.ts'],write:false,bundle:true,format:'esm',target:'es2022'})).outputFiles;
const common={modules:true,compatibilityDate:'2026-10-19'};
const mf=new Miniflare(convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[
  {...common,name:'site',compatibilityFlags:['nodejs_compat'],script:await readFile('dist-cloudflare/_worker.js','utf8'),
    serviceBindings:{RECAP:'recap'},outboundService:async()=>new Response(null,{status:502})},
  {...common,name:'recap',script:text,
    bindings:{LAB_MASTER:randomBytes(32).toString('base64'),LAB_ADMIN_HASH:createHash('sha256').update(pass).digest('hex'),RECAP_API_KEY:'fixture'},
    durableObjects:{LAB:{className:'LabState',useSQLite:true}},
    outboundService:async r=>{
      assert.equal(new URL(r.url).hostname,'open.feishu.cn');
      verification=(await r.text()).match(/验证码 (\d{6})/)?.[1];sent++;
      return Response.json({code:0});
    }},
]}));
async function call(path,body={},cookie='',status=200) {
  const {origin}=await mf.ready;
  const r=await mf.dispatchFetch(origin+'/api/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-QuantDash-Client':'lab',Cookie:cookie},body:typeof body==='string'?body:JSON.stringify(body)});
  const data=await r.json();
  assert.equal(r.status,status,path+' '+(data.error||''));
  assert.match(r.headers.get('cache-control'),/no-store/);
  const header=(r.headers.get('set-cookie')||'').split(';')[0];
  return {data,cookie:header||cookie};
}
try {
  await call('admin/dashboard',{},'',401);
  const admin=(await call('admin/login',{user:'admin',password:pass})).cookie;
  assert.match(admin,/^__Host-qd-admin=/);
  await call('lab-event','open.review.direct');
  const profile={channel:'feishu',at:'18:30'};
  const {cookie}=await call('subscriptions/verify',{...profile,target:'https://open.feishu.cn/open-apis/bot/v2/hook/fake-only-mock'});
  assert.match(cookie,/^__Host-qd-owner=/);
  assert.equal(sent,1);assert(verification);
  const result=await call('subscriptions/confirm',{...profile,code:verification},cookie);
  assert.equal(result.data.items[0].active,1);
  assert.equal((await call('subscriptions/list')).data.items.length,0);
  const d=(await call('admin/dashboard',{},admin)).data;
  assert.equal(d.metrics[0].page,'review');assert.equal(d.queues[0].n,1);
  assert(d.nextAlarm);assert(!JSON.stringify(d).includes('fake-only-mock'));
  const trial=(await call('subscriptions/trial',{channel:'feishu'},cookie)).data.items[0].trial;
  assert.equal(trial.state,'queued');
  const queued=(await call('admin/dashboard',{},admin)).data;
  assert.equal(queued.nextAlarm,trial.due);
  assert.deepEqual(queued.trials,[trial]);
  const cancelled=(await call('subscriptions/cancel-trial',{channel:'feishu',id:trial.id},cookie)).data.items[0].trial;
  assert.equal(cancelled.state,'cancelled');
  assert.equal(sent,1);
  await call('admin/publish',{report:'test fixture'},admin,400);
  await call('subscriptions/update',{...profile,active:false},cookie);
  await call('subscriptions/delete',profile,cookie);
  assert.equal((await call('subscriptions/list',{},cookie)).data.items.length,0);
  await call('admin/logout',{},admin);
  await call('admin/dashboard',{},admin,401);
  console.log('Pages → service binding → SQLite Durable Object: login, events, encrypted subscriptions, alarm and logout OK.');
} finally { await mf.dispose(); }
