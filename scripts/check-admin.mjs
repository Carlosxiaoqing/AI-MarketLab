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
const metrics = [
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
    const page = await browser.newPage({viewport:{width,height:840},serviceWorkers:"block"});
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
    assert.equal(await el("password").inputValue(),"");
    assert.equal(await page.evaluate(()=>localStorage.length + sessionStorage.length),0);
    assert.deepEqual(await el("stats").locator("dd").allTextContents(), ["30","11","8","4","5","3"]);
    assert.deepEqual(await el("deliveries").locator("td").allTextContents(),["企业微信","1","2","3","4"]);
    if (width >= 1280) assert(await page.locator(".panels .scroll").evaluateAll(items =>
      items.length === 2 && items.every(item => item.scrollWidth <= item.clientWidth + 1)));
    await snap("admin-dashboard");
    await el("days").selectOption("1");
    await page.getByText("暂无访问来源记录").waitFor();
    await el("days").selectOption("90");
    await el("daily").locator("tbody tr").nth(89).waitFor({state:"attached"});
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
    assert.equal(await el("summary").innerText(),"");
    assert(calls.includes("logout"));
    await login("offline-only");
    await el("dashboard").waitFor();
    logged = false;
    await el("refresh").click();
    await el("login").waitFor();
    assert.equal(await el("stats").innerText(),"");
    assert.deepEqual(errors,[]);
    console.log(width,"px / mocked admin login, counts, period, publication, logout and expiry passed");
    await page.close();
  }
} finally {
  await browser.close();
}
