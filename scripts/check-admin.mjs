// Offline browser test. Serve every local asset and backend reply via interception.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const origin = "https://quantdash.test";
const assets = new Map([
  ["/admin/", "admin/index.html"], ["/mark.svg", "mark.svg"],
  ["/admin/admin.css", "admin/admin.css"], ["/admin/admin.js", "admin/admin.js"],
]);
const today = "2026-12-23";
const trialStates = ["queued","sent","unknown","rejected","cancelled","expired"];
const trials = Array.from({length:30}, (_, i) => {
  const due = Date.parse("2026-12-23T16:01:03Z") - i*120000;
  return {
    id:(0x1A2B3C40+i).toString(16).toUpperCase(), channel:["weixin","feishu","wecom"][i%3],
    due, updated: i ? due+4000 : due-120000, state:trialStates[i%6],
  };
});
const metrics = [
  ["confirm","review","blog",2], ["command","review","blog",7],
  ["replace","review","blog",1], ["schedule","review","blog",4],
  ["open","home","github",22], ["open","home","direct",8],
  ["open","review","github",11], ["read","review","github",8],
  ["signup","home","direct",3], ["query","api","github",2],
  ["success","market","github",2], ["success","python","direct",5],
  ["run","average","direct",3], ["load","average","direct",3],
].map(([action,page,source,n])=>({d:today,action,page,source,n}));
const report = "# A 股收盘笔记｜2026-12-23　星期三\n\nmarket-report v0.2.5\n\n仅用于隔离环境的前端测试。";
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
if (process.env.SHOTS) await mkdir(process.env.SHOTS,{recursive:true});
try {
  for (const width of [1280,390,320]) {
    const page = await browser.newPage({viewport:{width,height:840},serviceWorkers:"block",timezoneId:"UTC"});
    page.setDefaultTimeout(5000);
    let logged = false, failed = false, published = 0;
    const errors = [], calls = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin || url.search) {
        errors.push("Unexpected network destination");
        return route.abort();
      }
      if (assets.has(url.pathname)) return route.fulfill({path:resolve("public",assets.get(url.pathname))});
      if (url.pathname === "/favicon.ico") return route.fulfill({status:204});
      if (req.method() !== "POST" || !url.pathname.startsWith("/api/admin/") ||
          req.headers()["x-quantdash-client"] !== "lab" || req.headers()["content-type"] !== "application/json") {
        errors.push("Unexpected request");
        return route.abort();
      }
      const send = (status,json)=>route.fulfill({status,json});
      const body = req.postDataJSON(), op = url.pathname.split("/").at(-1);
      calls.push(op);
      if (op === "login") {
        logged = body.user === "admin" && body.password === "offline-only";
        return logged ? send(200,{ok:true}) : send(401,{error:"账号或密码不正确。"});
      }
      if (!logged) return send(401,{error:"请先登录。"});
      if (op === "logout") { logged = false; return send(200,{ok:true}); }
      if (op === "publish") {
        published++;
        if (body.report !== report) return send(400,{error:"正式版校验失败"});
        return send(200,{content:"正式摘要 · <svg onload='bad'>"});
      }
      if (op !== "dashboard") return route.abort();
      if (failed) return send(503,{error:"服务暂不可用。"});
      const empty = body.days === 1;
      return send(200,{
        today,start:new Date(Date.parse(today)-(body.days-1)*86400000).toISOString().slice(0,10),
        metrics:empty ? [] : metrics,
        queues:[{channel:"feishu",active:1,n:5,due:1798011000000},{channel:"weixin",active:0,n:2,due:0}],
        deliveries:empty ? [] : ["sent","unknown","rejected","no_data"].map((state,i) => ({d:today,channel:"wecom",state,n:i+1})),
        ...(body.days === 30 ? {} : {trials:empty ? [] : trials}),
        report:{d:today,mode:"index",content:"上证指数 · 收盘"},automatic:true,nextAlarm:1798011000000,
      });
    });
    const el = id => page.locator("#"+id);
    const snap = async name => {
      assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),name+" overflow at "+width);
      if (process.env.SHOTS) await page.screenshot({path:resolve(process.env.SHOTS,name+"-"+width+".png"),fullPage:true});
    };
    const take = async text => {
      await el("file").setInputFiles({name:"report.md",mimeType:"text/markdown",buffer:Buffer.from(text)});
      await el("upload").getByRole("button", {name:"核对并发布"}).click();
    };
    await page.goto(origin+"/admin/");
    await el("login").waitFor();
    const subscriptionTitle = el("dashboard").locator(".line").filter({has:el("active")});
    const configure = subscriptionTitle.getByRole("link",{name:/配置我的推送/});
    assert(await configure.isHidden());
    await snap("admin-login");
    const login = async password => {
      await el("password").fill(password);
      await el("login").getByRole("button").click();
    };
    await login("wrong");
    await page.getByText("账号或密码不正确。").waitFor();
    assert.equal(await el("password").inputValue(),"");
    await login("offline-only");
    await el("dashboard").waitFor();
    assert(await subscriptionTitle.getByRole("heading",{name:"订阅与推送",exact:true}).isVisible());
    assert.equal(await el("active").innerText(),"当前启用 5 条 · 暂停 2 条");
    assert.deepEqual(await el("subscriptionActions").locator("tbody td").allTextContents(), ["2","1","7","4"]);
    assert(await configure.isVisible());
    assert.equal(await configure.getAttribute("href"),"/review/#subscribe");
    assert.equal(await configure.getAttribute("target"),"_blank");
    assert.deepEqual((await configure.getAttribute("rel")).split(/\s+/).sort(),["noopener","noreferrer"]);
    assert.equal(await el("password").inputValue(),"");
    assert.equal(await page.evaluate(()=>localStorage.length + sessionStorage.length),0);
    if (process.env.SHOTS) await subscriptionTitle.locator("..").screenshot({
      path:resolve(process.env.SHOTS,"subscription-entry-"+width+".png")
    });
    assert.deepEqual(await el("stats").locator("dd").allTextContents(), ["30","11","8","4","5","3"]);
    assert.deepEqual(await el("deliveries").locator("td").allTextContents(),["企业微信","1","2","3","4"]);
    const trialsSection = page.getByRole("region",{name:"定时试推记录",exact:true});
    assert.equal(await trialsSection.getByRole("button").count(),0);
    const rows = el("trials").locator("tbody tr");
    assert.equal(await rows.count(),30);
    assert.deepEqual(await rows.first().locator("td").allTextContents(),
      ["1A2B3C40","个人微信","待发送","2026/12/24 00:01:03","—"]);
    assert.deepEqual(await rows.nth(1).locator("td").allTextContents(),
      ["1A2B3C41","飞书","已受理","2026/12/23 23:59:03","2026/12/23 23:59:07"]);
    assert.deepEqual((await rows.locator("td:nth-child(3)").allTextContents()).slice(0,6),
      ["待发送","已受理","结果未知","已拒绝","已取消","已过期"]);
    assert(await el("trials").locator(".scroll").evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    if (width >= 1280) assert(await page.locator(".panels .scroll").evaluateAll(items =>
      items.length === 3 && items.every(item => item.scrollWidth <= item.clientWidth + 1)));
    await snap("admin-dashboard");
    await el("days").selectOption("1");
    await page.getByText("暂无访问来源记录").waitFor();
    await page.getByText("暂无定时试推记录").waitFor();
    await el("days").selectOption("30");
    await el("daily").locator("tbody tr").nth(29).waitFor({state:"attached"});
    assert.equal(await rows.count(),0);
    assert.deepEqual(await el("deliveries").locator("td").allTextContents(),["企业微信","1","2","3","4"]);
    await el("days").selectOption("90");
    await el("daily").locator("tbody tr").nth(89).waitFor({state:"attached"});
    assert.equal(await rows.count(),30);
    await snap("admin-quarter");
    failed = true;
    await el("refresh").click();
    await page.getByText("服务暂不可用。").waitFor();
    assert(await el("dashboard").isVisible());
    failed = false;
    await el("refresh").click();
    await el("status").waitFor({state:"hidden"});
    await take(report + "样例");
    await el("receipt").filter({hasText:"无法发布样例"}).waitFor();
    await take(report.replace(today,"2026-12-22"));
    await el("receipt").filter({hasText:"请核对日期"}).waitFor();
    assert.equal(published,0);
    await take(report);
    await el("confirm").waitFor();
    await snap("admin-confirm");
    await page.keyboard.press("Escape");
    await el("confirm").waitFor({state:"hidden"});
    assert.equal(published,0);
    await take(report+"x");
    await el("publish").click();
    await page.getByText("正式版校验失败").waitFor();
    await take(report);
    await el("publish").click();
    await page.getByText("今日正式版摘要已发布。").waitFor();
    assert.equal(published,2);
    assert.equal(await el("summary").locator("svg").count(),0);
    await el("logout").click();
    await el("login").waitFor();
    assert(await configure.isHidden());
    assert.equal(await el("summary").innerText(),"");
    assert.equal(await el("trials").innerText(),"");
    assert(calls.includes("logout"));
    await login("offline-only");
    await el("dashboard").waitFor();
    logged = false;
    await el("refresh").click();
    await el("login").waitFor();
    assert(await configure.isHidden());
    assert.equal(await el("stats").innerText(),"");
    assert.equal(await el("trials").innerText(),"");
    assert.deepEqual(errors,[]);
    console.log(width,"px / mocked admin login, counts, period, scheduled trials, publication, logout and expiry passed");
    await page.close();
  }
} finally {
  await browser.close();
}
