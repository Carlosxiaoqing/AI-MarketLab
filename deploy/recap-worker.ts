import { sendRecap, validateTarget, type Target } from './recap-channels.ts';
import { extractRecap, loadRecap } from './recap-data.ts';
import { validLabEvent } from './lab-events.ts';

// Only the production Pages service is bound to this Worker. It has no public route.
type RecordRow = Record<string, string | number>;
interface Storage {
  sql: { exec(query: string, ...args: (string|number)[]): { toArray(): RecordRow[] } };
  setAlarm(at: number): Promise<void>;
  getAlarm(): Promise<number|null>;
  transactionSync<T>(fn: () => T): T;
}
type Env = {
  LAB: { getByName(name:string): { fetch(request: Request): Promise<Response> } };
  LAB_MASTER: string; LAB_ADMIN_HASH: string; RECAP_API_KEY?: string;
};
const minute = 60000, day = 1440*minute, offset = 480*minute;
const beijing = (t: number) => new Date(t+offset).toISOString().slice(0,10);
const timestamp = (d:string, at:string) => Date.parse(d+'T'+at+':00+08:00');
const isTime = (value:unknown):value is string => typeof value === 'string' && /^(1[5-9]|2[0-3]):[0-5]\d$/.test(value) && value >= '15:10';
const ownerCookie = '__Host-qd-owner', adminCookie = '__Host-qd-admin';
export function nextRun(at:string, now:number) {
  if (!isTime(at)) throw new Error('invalid time');
  let t=timestamp(beijing(now),at);
  while (t<=now || [6,0].includes(new Date(t+offset).getUTCDay())) t+=day;
  return t;
}
const encode = (s:string) => new TextEncoder().encode(s);
const to64 = (a:Uint8Array) => btoa(String.fromCharCode(...a));
const from64 = (s:string) => Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const token = () => to64(crypto.getRandomValues(new Uint8Array(32))).replaceAll('/','_').replaceAll('+','-').slice(0,43);
async function hash(s:string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
}
function equal(a:string,b:string){
  if(!b || a.length!==b.length) return false;
  let diff=0;
  for(let i=0;i<a.length;i++) diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function cookie(r:Request,name:string) {
  const v = (r.headers.get('cookie') || '').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
  return v && /^[a-zA-Z0-9_-]{43}$/.test(v) ? v : '';
}
function reply(body:unknown,status=200,set?:[string,string,number]) {
  const headers=new Headers({'Cache-Control':'private, no-store'});
  if(set) headers.set('Set-Cookie',set[0]+'='+set[1]+'; Max-Age='+set[2]+'; Secure; HttpOnly; SameSite=Strict; Path=/');
  return Response.json(body,{status,headers});
}
const fail=(message:string,status=400) => reply({error:message},status);
const busy=()=>fail('操作频繁，请稍后再试。',429);

export default {
  async fetch(request:Request,env:Env){
    if (new URL(request.url).hostname !== 'lab.internal') return new Response(null,{status:404});
    return env.LAB.getByName('marketlab-v1').fetch(request);
  }
};

export class LabState {
  private db:Storage;
  private env:Env;
  private fetcher:typeof fetch;
  private key:Promise<CryptoKey>;
  constructor(ctx:{storage:Storage},env:Env, fetcher: typeof fetch=fetch){
    this.db=ctx.storage;
    this.env=env;
    this.fetcher=typeof fetcher==='function' ? fetcher : fetch;
    this.key=crypto.subtle.importKey('raw',from64(env.LAB_MASTER),'AES-GCM',false,['encrypt','decrypt']);
    this.q(`
      CREATE TABLE IF NOT EXISTS metrics(d TEXT, action TEXT, page TEXT, source TEXT, n INTEGER, PRIMARY KEY(d,action,page,source));
      CREATE TABLE IF NOT EXISTS limits(k TEXT PRIMARY KEY, n INTEGER, until INTEGER);
      CREATE TABLE IF NOT EXISTS sessions(k TEXT PRIMARY KEY, until INTEGER);
      CREATE TABLE IF NOT EXISTS pending(owner TEXT PRIMARY KEY, addr TEXT, channel TEXT, data TEXT, proof TEXT, attempts INTEGER, until INTEGER);
      CREATE TABLE IF NOT EXISTS subscriptions(addr TEXT PRIMARY KEY, owner TEXT, channel TEXT, data TEXT, at TEXT, active INTEGER, due INTEGER, state TEXT, changed INTEGER, UNIQUE(owner,channel));
      CREATE INDEX IF NOT EXISTS queue ON subscriptions(active,due);
      CREATE TABLE IF NOT EXISTS deliveries(d TEXT, addr TEXT, channel TEXT, state TEXT, updated INTEGER, PRIMARY KEY(d,addr));
      CREATE TABLE IF NOT EXISTS trials(id TEXT PRIMARY KEY,addr TEXT,owner TEXT,channel TEXT,due INTEGER,state TEXT,updated INTEGER);
      CREATE INDEX IF NOT EXISTS trial_queue ON trials(state,due);
      CREATE INDEX IF NOT EXISTS trial_target ON trials(addr,due);
      CREATE TABLE IF NOT EXISTS reports(d TEXT PRIMARY KEY, content TEXT, mode TEXT);

    `);
  }
  private q(query:string,...args:(string|number)[]){return this.db.sql.exec(query,...args).toArray()}
  private async seal(value:string, label:string){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode(label)},await this.key,encode(value));
    return to64(iv)+'.'+to64(new Uint8Array(cipher));
  }
  private async open(value:string,label:string) {
    const [iv,data]=value.split('.');
    return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(iv),additionalData:encode(label)},await this.key,from64(data)));
  }
  private allow(k:string,limit:number,period:number,now:number){
    const row=this.q('SELECT n,until FROM limits WHERE k=?',k)[0];
    if(!row || Number(row.until)<=now) this.q('INSERT OR REPLACE INTO limits VALUES(?,1,?)',k,now+period);
    else if(Number(row.n)>=limit) return false;
    else this.q('UPDATE limits SET n=n+1 WHERE k=?',k);
    return true;
  }
  private configured(){
    return Boolean(this.env.RECAP_API_KEY);
  }
  private deadline(now:number) {
    const next=this.q(`SELECT min(t) AS first FROM (
      SELECT min(due) t FROM subscriptions WHERE active=1
      UNION ALL SELECT min(due) FROM trials WHERE state='queued'
      UNION ALL SELECT min(until) FROM pending
      UNION ALL SELECT min(until) FROM sessions)`)[0]?.first;
    return Math.max(now+1000,Math.min(Number(next)||Infinity, timestamp(beijing(now+day),'00:05')));
  }
  private async plan(now:number) {
    // Read the earliest due item after the asynchronous alarm lookup. Never
    // postpone an alarm registered by another in-flight subscription.
    const scheduled=await this.db.getAlarm();
    const deadline=this.deadline(now);
    if(!scheduled || scheduled>deadline) await this.db.setAlarm(deadline);
  }
  private cleanup(now:number) {
    for(const table of ['limits','sessions','pending'])this.q('DELETE FROM '+table+' WHERE until<=?',now);
    this.q('DELETE FROM metrics WHERE d<?',beijing(now-89*day));
    this.q('DELETE FROM deliveries WHERE d<?',beijing(now-30*day));
    this.q('DELETE FROM trials WHERE due<?',now-30*day);
    this.q('DELETE FROM reports WHERE d<?',beijing(now-1*day));
  }
  async fetch(request:Request):Promise<Response>{
    try { return await this.handle(request) }
    catch { return fail('服务暂不可用，请稍后重试。',503) }
  }
  private async handle(request:Request):Promise<Response>{
    const path=new URL(request.url).pathname;
    if(request.method!=='POST')return fail('请求无效。',405);
    const now=Date.now(), today=beijing(now);
    const body=await request.json() as Record<string,unknown>;
    if(!body || typeof body!=='object'||Array.isArray(body)) return fail('输入无效。');
    if(path==='/api/lab-event') {
      if(!validLabEvent(body.event))return fail('输入无效。');
      const [action,page,source]=body.event.split('.');
      this.q('INSERT INTO metrics VALUES(?,?,?,?,1) ON CONFLICT(d,action,page,source) DO UPDATE SET n=n+1',today,action,page,source);
      if(!await this.db.getAlarm())await this.plan(now);
      return reply({ok:true});
    }
    const client=await hash(this.env.LAB_MASTER+'|client|'+(request.headers.get('X-Lab-Address') || 'local'));
    if(path.startsWith('/api/admin/')) {
      if(!await this.db.getAlarm())await this.plan(now);
      return this.admin(request,path.slice(11),body,client,now);
    }
    if(!path.startsWith('/api/subscriptions/'))return fail('页面不存在。',404);
    const op=path.slice('/api/subscriptions/'.length);
    if(!await this.db.getAlarm())await this.plan(now);
    const prior=cookie(request,ownerCookie), handle=prior||token(), owner=await hash(handle);
    const list=()=>this.q('SELECT addr,channel,at,active,due,state,changed FROM subscriptions WHERE owner=? ORDER BY channel',owner)
      .map(({addr,...item})=>({...item,trial:this.q('SELECT id,channel,due,updated,state FROM trials WHERE owner=? AND addr=? ORDER BY rowid DESC LIMIT 1',owner,addr)[0]||null}));
    const state=()=>reply({items:list(),automatic:this.configured(),today,reportReady:Boolean(this.q('SELECT 1 FROM reports WHERE d=?',today).length)});
    if(op==='list')return state();
    if(!this.allow('change'+client,40,10*minute,now))return busy();
    if(op==='verify'){
      if(!isTime(body.at))return fail('请选择北京时间 15:10 至 23:59。');
      let target:Target;
      try {target=validateTarget(body as unknown as Target)}catch{return fail('请检查所选渠道的推送凭据或官方机器人地址。')}
      const addr=await hash(this.env.LAB_MASTER+'|addr|'+target.channel+'|'+target.target);
      if(!this.allow('otpClient'+client,8,60*minute,now)||!this.allow('otp'+addr,1,minute,now)||
         !this.allow('otpHour'+addr,4,60*minute,now)||!this.allow('otpGlobal',120,60*minute,now))return busy();
      const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
      const proof=await hash(this.env.LAB_MASTER+'|otp|'+owner+code);
      const data=await this.seal(JSON.stringify(target),addr);
      this.q('INSERT OR REPLACE INTO pending VALUES(?,?,?,?,?,0,?)',owner,addr,target.channel,data,proof,now+10*minute);
      await this.plan(now);
      const result=await sendRecap(target,'QuantDash 量研台订阅验证码 '+code+'，10 分钟内有效。仅在本人配置每日复盘时输入。如非本人操作请忽略。',this.fetcher);
      if(result==='rejected'){
        this.q('DELETE FROM pending WHERE owner=? AND proof=?',owner,proof);
        return fail('平台拒收，请检查机器人地址、关键词或签名设置。',422);
      }
      return reply({verification:result},200,[ownerCookie,handle,31536000]);
    }
    if(!prior) return fail('请先在本浏览器验证接收渠道。',401);
    if(op==='confirm'){
      if(!isTime(body.at)||typeof body.code!=='string'||!/^\d{6}$/.test(body.code))return fail('请输入六位验证码并确认时间。');
      const proof=await hash(this.env.LAB_MASTER+'|otp|'+owner+body.code);
      const row=this.q('SELECT * FROM pending WHERE owner=? AND until>?',owner,now)[0];
      if(!row || Number(row.attempts)>=5)return fail('验证已失效，请重新获取。',410);
      if(!equal(proof,String(row.proof))||body.channel!==row.channel){
        this.q('UPDATE pending SET attempts=attempts+1 WHERE owner=?',owner);
        return fail('验证码错误，请核对接收渠道。');
      }
      const at=body.at;
      this.db.transactionSync(()=>{
        this.q('DELETE FROM pending WHERE owner=?',owner);
        // Rebinding either end must not inherit a queued trial from the previous pairing.
        this.q("UPDATE trials SET state='cancelled',updated=? WHERE state='queued' AND (addr=? OR (owner=? AND channel=?))",now,row.addr,owner,row.channel);
        this.q('INSERT OR REPLACE INTO subscriptions VALUES(?,?,?,?,?,1,?,?,?)',row.addr,owner,row.channel,row.data,at,nextRun(at,now),'ready',now);
      });
      await this.plan(now);
      return state();
    }
    if(typeof body.channel!=='string')return fail('请选择渠道。');
    const row=this.q('SELECT * FROM subscriptions WHERE owner=? AND channel=?',owner,body.channel)[0];
    if(!row)return fail('未找到订阅。',404);
    const cancelQueued=()=>this.q("UPDATE trials SET state='cancelled',updated=? WHERE state='queued' AND addr=? AND owner=?",now,row.addr,owner);
    if(op==='trial') {
      if(!row.active)return fail('请先恢复订阅。');
      // One fixed message to this browser's verified destination only. No custom
      // content, time, URL, or recipient is accepted from the caller.
      if(this.q("SELECT 1 FROM trials WHERE addr=? AND state='queued'",row.addr).length)return state();
      if(this.q("SELECT 1 FROM trials WHERE addr=? AND state!='cancelled' AND due>?",row.addr,now-13*minute).length)
        return fail('同一接收方每 15 分钟可试推一次。',429);
      if(!this.allow('trialClient'+client,12,60*minute,now)||!this.allow('trialGlobal',120,60*minute,now))return busy();
      const id=crypto.randomUUID().slice(0,8).toUpperCase();
      this.q("INSERT INTO trials VALUES(?,?,?,?,?,'queued',?)",id,row.addr,owner,row.channel,now+2*minute,now);
    } else if(op==='cancel-trial') {
      if(typeof body.id!=='string'||!this.q("UPDATE trials SET state='cancelled',updated=? WHERE id=? AND owner=? AND addr=? AND state='queued' RETURNING id",now,body.id,owner,row.addr).length)
        return fail('试推已处理或不存在，请刷新查看。',409);
    } else if(op==='delete') {
      cancelQueued();
      this.q('DELETE FROM subscriptions WHERE addr=?',row.addr);
      this.q('DELETE FROM pending WHERE addr=? OR (owner=? AND channel=?)',row.addr,owner,row.channel);
    } else if(op==='update' && isTime(body.at) && typeof body.active==='boolean'){
      if(!body.active)cancelQueued();
      this.q('UPDATE subscriptions SET at=?,active=?,due=?,changed=? WHERE addr=?',body.at,+body.active,nextRun(body.at,now),now,row.addr);
    } else return fail('配置无效。');
    await this.plan(now);
    return state();
  }

  private async admin(request:Request,op:string,body:Record<string,unknown>,client:string,now:number){
    const today=beijing(now), sid=await hash(cookie(request,adminCookie));
    if(op==='login'){
      if(!this.allow('admin'+client,6,15*minute,now) || !this.allow('login',120,15*minute,now))return busy();
      const proof=await hash(String(body.password||''));
      if(body.user!=='admin' || !equal(proof,this.env.LAB_ADMIN_HASH)) return fail('账号或密码不正确。',401);
      const session=token();
      this.q('DELETE FROM sessions WHERE k=?',sid);
      this.q('INSERT INTO sessions VALUES(?,?)',await hash(session),now+8*60*minute);
      await this.plan(now);
      return reply({ok:true},200,[adminCookie,session,8*3600]);
    }
    if(op==='logout'){
      this.q('DELETE FROM sessions WHERE k=?',sid);
      return reply({ok:true},200,[adminCookie,'',0]);
    }
    if(!this.q('SELECT 1 FROM sessions WHERE k=? AND until>?',sid,now).length)return fail('请先登录。',401);
    if(op==='authenticated')return reply({ok:true});
    if(op==='publish'){
      const content=typeof body.report==='string' && extractRecap(today,body.report,now);
      if(!content)return fail('需要本交易日收盘后生成的正式版 market-report Markdown，请检查版本、日期与数据完整性。');
      this.q("INSERT OR REPLACE INTO reports VALUES(?,?,'official')",today,content);
      await this.plan(now);
      return reply({content});
    }
    if(op!=='dashboard')return fail('未找到请求。',404);
    const days=[1,7,30,90].includes(Number(body.days))?Number(body.days):7;
    const start=beijing(now-(days-1)*day);
    const metrics=this.q('SELECT d,action,page,source,n FROM metrics WHERE d>=? ORDER BY d DESC,n DESC',start);
    const queues=this.q('SELECT channel,active,count(*) AS n,min(due) AS due FROM subscriptions GROUP BY channel,active');
    const deliveries=this.q('SELECT d,channel,state,count(*) AS n FROM deliveries WHERE d>=? GROUP BY d,channel,state ORDER BY d DESC',start);
    const report=this.q('SELECT d,mode,content FROM reports WHERE d=?',today)[0]||null;
    const trials=this.q('SELECT id,channel,due,updated,state FROM trials WHERE due>=? ORDER BY due DESC LIMIT 30',timestamp(start,'00:00'));
    return reply({today,start,metrics,queues,deliveries,trials,report,automatic:this.configured(),nextAlarm:await this.db.getAlarm()});
  }

  // Only one shared summary per Beijing trading date. Missing data is never
  // replaced by a sample or an older close. Reserve the one daily upstream request before issuing it.
  private async report(today:string,now:number){
    const existing=this.q('SELECT content FROM reports WHERE d=?',today)[0];
    if(existing)return String(existing.content);
    if(!this.env.RECAP_API_KEY || !this.allow('data'+today,1,day,now))return null;
    const content=await loadRecap(today,this.fetcher,this.env.RECAP_API_KEY,now);
    if(content)this.q("INSERT OR IGNORE INTO reports VALUES(?,?,'index')",today,content);
    return String(this.q('SELECT content FROM reports WHERE d=?',today)[0]?.content||'')||null;
  }
  async alarm(){
    const now=Date.now(),today=beijing(now);
    // A watchdog recovers the queue even after interruption during external IO.
    await this.db.setAlarm(now+2*minute);
    this.cleanup(now);
    // Trials run through the same persisted alarm and provider adapter, but
    // never consume the daily market request or the regular delivery slot.
    const dueTests=this.q(`SELECT t.*,s.data FROM trials t LEFT JOIN subscriptions s
      ON s.addr=t.addr AND s.owner=t.owner AND s.channel=t.channel AND s.active=1
      WHERE t.state='queued' AND t.due<=? ORDER BY t.due LIMIT 4`,now);
    await Promise.all(dueTests.map(row=>this.deliverTrial(row)));
    const rows=this.q('SELECT * FROM subscriptions WHERE active=1 AND due<=? ORDER BY due LIMIT 20',now);
    if(rows.length){
      const content=await this.report(today,now);
      for(let i=0;i<rows.length;i+=4){
        await Promise.all(rows.slice(i,i+4).map(row=>this.deliver(row,content,today)));
      }
    }
    // No asynchronous work between inspecting the queue and arming it.
    await this.db.setAlarm(this.deadline(Date.now()));
  }
  private async deliverTrial(row:RecordRow) {
    const {id,addr,data,due}=row;
    const target=data ? await this.open(String(data),String(addr)).then(x=>JSON.parse(x) as Target).catch(()=>null) : null;
    const now=Date.now();
    const state=!data ? 'cancelled' : now-Number(due)>5*minute ? 'expired' : target ? 'unknown' : 'rejected';
    // Cancellation, deletion, pausing or rebinding while decrypting invalidates
    // the claim. Claim before outbound I/O to avoid resends on alarm replay.
    const claimed=this.q("UPDATE trials SET state=?,updated=? WHERE id=? AND state='queued' RETURNING id",state,now,id);
    if(!claimed.length || state!=='unknown' || !target)return;
    const at=new Date(Number(due)+offset).toISOString().slice(0,19).replace('T',' ');
    const result=await sendRecap(target,'QuantDash 量研台｜定时试推 '+id+'。计划时间 '+at+'（北京时间）。本条仅用于核对接收渠道，不含行情。',this.fetcher);
    this.q('UPDATE trials SET state=?,updated=? WHERE id=?',result,Date.now(),id);
  }
  private async deliver(row:RecordRow,content:string|null,today:string) {
    const address=String(row.addr),at=String(row.at);
    const stillDue=()=>this.q('SELECT 1 FROM subscriptions WHERE addr=? AND due=? AND active=1 AND changed=?',address,row.due,row.changed).length;
    const now=Date.now(), date=beijing(Number(row.due)),scheduled=timestamp(date,at);
    if(!stillDue())return;
    const reschedule=(state:string,due=nextRun(at,now))=>this.q('UPDATE subscriptions SET state=?,due=? WHERE addr=?',state,due,address);
    if(this.q('SELECT 1 FROM deliveries WHERE d=? AND addr=?',date,address).length){
      reschedule('ready');return;
    }
    if(!content || date!==today || today!==beijing(now) || now-scheduled>60*minute){
      if(date===today && now-scheduled<55*minute && beijing(now+5*minute)===today){
        reschedule('pending',now+5*minute);return;
      }
      this.q("INSERT OR IGNORE INTO deliveries VALUES(?,?,?,'no_data',?)",date,address,row.channel,now);
      reschedule('no_data');return;
    }
    const target=await this.open(String(row.data),address).then(x=>JSON.parse(x) as Target).catch(()=>null);
    if(!stillDue()||beijing(Date.now())!==today)return;
    // Mark the slot before network IO. A lost acknowledgement must never
    // lead to a second message after an alarm retry or a time change.
    const claimed=this.db.transactionSync(()=>{
      const newClaim=this.q("INSERT OR IGNORE INTO deliveries VALUES(?,?,?,'unknown',?) RETURNING d",today,address,row.channel,now);
      if(newClaim.length)reschedule('unknown');
      return newClaim.length>0;
    });
    if(!claimed)return;
    const status=target ? await sendRecap(target,content,this.fetcher) : 'rejected';
    this.q('UPDATE deliveries SET state=?,updated=? WHERE d=? AND addr=?',status,Date.now(),today,address);
    this.q('UPDATE subscriptions SET state=? WHERE addr=? AND changed=?',status,address,row.changed);
  }
}
