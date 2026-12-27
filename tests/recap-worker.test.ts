import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { LabState, nextRun } from '../deploy/recap-worker.ts';
import { createPreviewHandler } from '../deploy/cloudflare-preview.ts';

const password='only-test-password';
const time=(at:string)=>Date.parse('2026-12-25T'+at+':00+08:00');
const base='https://quantdash-marketlab.pages.dev';
const target={channel:'wecom',target:'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=mock-private-key',at:'18:30'};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');

function harness(t:any, failData=false) {
  t.mock.timers.enable({apis:['Date'],now:time('15:00')});
  const db=new DatabaseSync(':memory:');
  let alarm=0;
  const storage={
    sql:{exec:(query:string,...args:(number|string)[])=>{
      if(query.includes('CREATE TABLE')){db.exec(query);return {toArray:()=>[]}}
      const rows=db.prepare(query).all(...args) as Record<string,number|string>[];
      return {toArray:()=>rows};
    }},
    async getAlarm(){return alarm||null},
    async setAlarm(x:number){alarm=x},
    transactionSync<T>(fn:()=>T){db.exec('BEGIN');try{const out=fn();db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}
  };
  const calls:string[]=[], messages:string[]=[];
  const mock:typeof fetch=async(input,init)=>{
    const url=new URL(String(input));
    calls.push(url.hostname);
    if(url.hostname==='api.quantdash.net'){
      assert.equal(new Headers(init?.headers).get('X-API-Key'),'fixture');
      const today=Math.floor((Date.now()+8*3600000)/86400000)*86400000-8*3600000;
      const bar={timestamp:[time('00:00')-86400000,today],amount:[1e9,2e9],close:[900,1000]};
      return Response.json(failData?{}:{data:{'000001.SH':bar,'399001.SZ':bar,'399006.SZ':bar}});
    }
    assert(['qyapi.weixin.qq.com','sctapi.ftqq.com','open.feishu.cn'].includes(url.hostname));
    messages.push(String(init?.body));
    return Response.json({code:0,errcode:0});
  };
  const state=new LabState({storage},{LAB_MASTER:Buffer.alloc(32,7).toString('base64'),LAB_ADMIN_HASH:hash(password),RECAP_API_KEY:'fixture', LAB:null!},mock);
  const app=createPreviewHandler(mock,()=>{});
  const request=async(path:string,data:any={},cookie='',origin=base)=>{
    const r=await app.fetch(new Request(base+'/api/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie,'X-QuantDash-Client':'lab'},
      body:typeof data==='string'?data:JSON.stringify(data)}),{RECAP:state, ASSETS:{fetch:mock}});
    return {status:r.status,body:await r.json() as any,cookie:r.headers.get('Set-Cookie')?.split(';')[0]||'',attributes:r.headers.get('Set-Cookie')||''};
  };
  const subscribe=async(config=target,prior='')=>{
    const check=await request('subscriptions/verify',config,prior);
    assert.equal(check.status,200);
    assert.match(check.attributes,/HttpOnly; SameSite=Strict/);
    const code=messages.at(-1)?.match(/验证码 (\d{6})/)?.[1];
    assert(code);
    const data={channel:config.channel,at:config.at,code};
    assert.equal((await request('subscriptions/confirm',data)).status,401);
    const res=await request('subscriptions/confirm',data,check.cookie);
    assert.equal(res.body.items.at(0).active,1);
    assert(!JSON.stringify(res).includes('mock-private-key'));
    assert.equal((await request('subscriptions/confirm',data,check.cookie)).status,410);
    return check.cookie;
  };
  const run=async(at:number)=>{ t.mock.timers.setTime(at);alarm=0;await state.alarm() };
  return {db,request,subscribe,run,calls,messages,next:()=>alarm};
}
test('Beijing workday boundaries, including after configured time and Friday',()=>{
  assert.equal(nextRun('15:10',time('15:09')),time('15:10'));
  assert.equal(nextRun('18:30',time('18:30')),time('18:30')+3*86400000);
  assert.equal(nextRun('23:59',time('23:58')),time('23:59'));
  assert.throws(()=>nextRun('15:09',time('14:00')));
});

test('verified destinations are encrypted, scoped, editable and cancellable',async t=>{
  const {subscribe,db,request,calls,run}=harness(t);
  assert.equal((await request('subscriptions/verify',target,'','https://other.example')).status,403);
  assert.equal((await request('subscriptions/verify',{...target,at:'09:00'})).status,400);
  assert.equal((await request('subscriptions/verify',{...target,target:'https://example.com'})).status,400);
  assert.equal(calls.length,0);
  const cookie=await subscribe();
  const list=await request('subscriptions/list',{},cookie);
  assert.equal(list.body.items[0].due,time('18:30'));
  assert(!JSON.stringify(db.prepare('SELECT * FROM subscriptions').all()).includes('private-key'));
  assert.equal((await request('subscriptions/list')).body.items.length,0);
  assert.equal((await request('subscriptions/verify',target,cookie)).status,429);
  const update={channel:'wecom',active:false,at:'19:00'};
  assert.equal((await request('subscriptions/update',update,cookie)).body.items[0].active,0);
  await run(time('18:40'));
  assert.equal(calls.length,1);
  assert.equal((await request('subscriptions/update',{...update,active:true},cookie)).body.items[0].due,time('19:00'));
  assert.equal((await request('subscriptions/delete',update,cookie)).body.items.length,0);
  await run(time('19:10')); assert.equal(calls.length,1);
});
test('one daily batch is shared, alarm replay and retiming cannot duplicate any delivery', async t=>{
  const {subscribe,request,messages,calls,run,next,db}=harness(t);
  const cookie=await subscribe();
  await subscribe({channel:'weixin',target:'SCT123456abcdef',at:'18:30'},cookie);
  await subscribe({channel:'feishu',target:'https://open.feishu.cn/open-apis/bot/v2/hook/mock-private-key',at:'18:30'},cookie);
  await run(time('15:11'));assert.equal(next(),time('18:30'));
  await run(time('18:30'));await run(time('18:31'));
  await request('subscriptions/update',{channel:'wecom',active:true,at:'19:30'},cookie);
  await run(time('19:30'));
  assert.equal(messages.length,6);
  assert.equal(calls.filter(c=>c==='api.quantdash.net').length,1);
  assert(messages.slice(3).every(x=>x.includes('上证指数') && x.includes('2026-12-25')));
  assert.equal(db.prepare("SELECT * FROM deliveries WHERE state='sent'").all().length,3);
});
test('missing close causes no message, limits provider requests and does not use samples',async t=>{
  const {subscribe,request,messages,calls,run}=harness(t,true);
  const cookie=await subscribe();
  await run(time('18:30')); await run(time('18:31')); await run(time('19:30'));
  assert.equal(calls.filter(c=>c==='api.quantdash.net').length,1);
  assert.equal(messages.length,1);
  assert.equal((await request('subscriptions/list',{},cookie)).body.items[0].state,'no_data');
});
test('admin login, allowlisted daily events, privacy, report validation, logout and expiry',async t=>{
  const {request,run}=harness(t);
  assert.equal((await request('admin/dashboard')).status,401);
  assert.equal((await request('admin/publish',{report:'draft'})).status,401);
  assert.equal((await request('admin/login',{user:'admin',password:'bad'})).status,401);
  const {cookie}=await request('admin/login',{user:'admin',password});
  assert.match(cookie,/^__Host-qd-admin=/);
  assert.equal((await request('admin/publish',{report:'draft'},cookie)).status,400);
  assert.equal((await request('lab-event','open.home.github')).status,200);
  assert.equal((await request('lab-event','open.home.github')).status,200);
  assert.equal((await request('lab-event','success.market.direct')).status,200);
  assert.equal((await request('lab-event','open.home.arbitrary')).status,400);
  const d=await request('admin/dashboard',{days:1},cookie);
  assert.equal(d.body.metrics[0].n,2);
  assert.equal(d.body.metrics.length,2);
  assert(!JSON.stringify(d.body).includes(password));
  assert.equal((await request('admin/logout',{},cookie)).status,200);
  assert.equal((await request('admin/dashboard',{},cookie)).status,401);
  const again=await request('admin/login',{user:'admin',password});
  await run(time('23:01'));
  assert.equal((await request('admin/dashboard',{},again.cookie)).status,401);
});

test('Sunday trials use real alarm scheduling, leave daily summaries alone, and show anonymised matching IDs in admin',async t=>{
  const {request,subscribe,run,next,messages,calls}=harness(t);
  const now=time('19:00')+2*86400000;
  await run(now);
  const owner=await subscribe();
  await subscribe({channel:'weixin',target:'SCT123456abcdef',at:'18:30'},owner);
  await subscribe({channel:'feishu',target:'https://open.feishu.cn/open-apis/bot/v2/hook/mock-private-key',at:'18:30'},owner);
  let admin=(await request('admin/login',{user:'admin',password})).cookie;
  const dashboard=async()=>(await request('admin/dashboard',{days:7},admin)).body;
  const ids=new Set<string>();
  for(const channel of ['wecom','weixin','feishu']){
    assert.equal((await request('subscriptions/trial',{channel})).status,401);
    const trial=async()=>{
      const x=await request('subscriptions/trial',{channel},owner);
      assert.equal(x.status,200);
      return x.body.items.find((item:any)=>item.channel===channel).trial;
    };
    const row=await trial();
    assert.match(row.id,/^[A-F0-9]{8}$/);
    assert.equal(row.state,'queued');
    assert.equal(row.due,now+120000);
    assert.deepEqual(await trial(),row);
    ids.add(row.id);
  }
  assert.equal(ids.size,3);
  assert.equal(next(),now+120000);
  assert.equal((await dashboard()).trials.length,3);
  await run(now+119999);
  assert.equal(messages.length,3);
  await run(now+120000);
  await run(now+120100);
  assert.equal(messages.length,6);
  assert.equal(calls.includes('api.quantdash.net'),false);
  const d=await dashboard();
  assert.deepEqual(d.deliveries,[]);
  assert.equal(d.trials.length,3);
  for(const row of d.trials){
    assert.deepEqual(Object.keys(row).sort(),['channel','due','id','state','updated']);
    assert(ids.delete(row.id));assert.equal(row.state,'sent');
    assert.equal(messages.filter(text=>text.includes('试推 '+row.id)&&text.includes('19:02:00')).length,1);
  }
  assert.equal((await request('subscriptions/trial',{channel:'weixin'},owner)).status,429);
  assert.equal((await request('subscriptions/cancel-trial',{channel:'weixin',id:d.trials.find((s:any)=>s.channel==='weixin').id},owner)).status,409);
  assert.equal((await request('subscriptions/list',{},owner)).body.items.every((i:any)=>i.state==='ready' && i.trial.state==='sent'),true);
  await run(time('18:30')+3*86400000);
  assert.equal(calls.filter(name=>name==='api.quantdash.net').length,1);
  admin=(await request('admin/login',{user:'admin',password})).cookie;
  const results=(await dashboard()).deliveries;
  assert.equal(results.length,3);
  assert(results.every((r:any)=>r.state==='sent'&&r.n===1));
  assert.equal((await dashboard()).trials.length,3);
});

test('trials require a verified owner, can be cancelled, and stop after pause, removal or expiry',async t=>{
  const {request,subscribe,run,messages,db}=harness(t);
  const owner=await subscribe(), other=await subscribe({...target,target:target.target+'2'});
  const trial={channel:'wecom'};
  const schedule=async()=> (await request('subscriptions/trial',trial,owner)).body.items[0].trial;
  const row=await schedule();
  const cancel={...trial,id:row.id};
  assert.equal((await request('subscriptions/cancel-trial',cancel,other)).status,409);
  assert.equal((await request('subscriptions/cancel-trial',cancel,owner)).body.items[0].trial.state,'cancelled');
  await schedule();
  const change=async(active:boolean)=>(await request('subscriptions/update',{...trial,at:'18:30',active},owner)).body.items[0];
  assert.equal((await change(false)).trial.state,'cancelled');
  assert.equal((await request('subscriptions/trial',trial,owner)).status,400);
  await change(true);
  await schedule();
  await run(time('15:08'));
  assert.equal((await request('subscriptions/list',{},owner)).body.items[0].trial.state,'expired');
  await run(time('15:17'));await schedule();
  await request('subscriptions/delete',trial,owner);
  await run(time('15:19'));
  assert.equal(db.prepare("SELECT * FROM trials WHERE state='cancelled'").all().length,3);
  assert.equal(messages.length,2);
});
