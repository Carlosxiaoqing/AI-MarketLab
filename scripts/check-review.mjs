// Exercise a built Pages site on loopback. Block every off-site request.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const base = "http://127.0.0.1:8788";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  for (const width of [1280, 390, 320]) {
    const context = await browser.newContext({ viewport:{width,height:840},acceptDownloads:true });
    const events = [], unexpected = [], errors = [], subscriptions = [];
    let items = [], offline = false;
    // No subscription request leaves Playwright, even on the local preview.
    const stub = async (route, request, url) => {
      assert.equal(request.method(), "POST");
      assert.equal(request.headers()["x-quantdash-client"], "lab");
      assert.equal(url.search, "");
      const name = url.pathname.split("/").at(-1);
      const data = request.postDataJSON(), { channel, at } = data;
      subscriptions.push({ name, data });
      if (offline) return route.fulfill({status:503, json:{error:"推送服务暂不可用。"}});
      if (name === "verify") {
        if (data.target === "wrong") return route.fulfill({status:422, json:{error:"请检查接收凭据"}});
        return route.fulfill({ json: { verification: channel === "wecom" ? "unknown" : "sent" } });
      }
      if (name === "confirm" && data.code !== "012345") {
        return route.fulfill({status:400, json:{error:"验证码错误"}});
      }
      if (["confirm","update"].includes(name)) {
        items = items.filter(item=>item.channel!==channel);
        items.push({channel,at,active:Number(data.active ?? true),due:Date.UTC(2026,11,25,10,30),state:"ready"});
      } else if (name === "delete") items = items.filter(item=>item.channel!==channel);
      else assert.equal(name, "list");
      return route.fulfill({json:{items,automatic:width!==320,today:"2026-12-25",reportReady:false}});
    };
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== base) return route.abort();
      if (url.pathname.startsWith("/api/subscriptions/")) return stub(route, request, url);
      if (url.pathname === "/api/lab-event") events.push(request.postData());
      if (url.pathname === "/api/skill-channels") return route.fulfill({json:{tencent:{},clawhub:{}}});
      if (url.pathname.includes("/http") || url.pathname.startsWith("/python/")) {
        unexpected.push(url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(base + "/?utm_source=github");
    const link = page.locator('a[href^="/review/"]:visible').first();
    await link.waitFor();
    assert(events.includes("open.home.github"));
    if (process.env.SHOTS) await page.screenshot({ path:process.env.SHOTS+"/home-"+width+".png" });
    const [review] = await Promise.all([context.waitForEvent("page"),link.click()]);
    review.on("pageerror", e => errors.push(e.message));
    review.setDefaultTimeout(6000);
    await review.waitForLoadState();
    assert.match(await review.title(), /每日复盘.*合成教学样例/);
    assert.equal(await review.locator('[id^="sec"]').count(), 17);
    assert.equal(await review.locator("input[type=password]:visible").count(),0);
    const fits = () => review.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
    if (process.env.SHOTS) await review.screenshot({path:process.env.SHOTS+"/review-"+width+".png"});
    assert(await fits(), "horizontal overflow at " + width);
    await review.locator("#query").fill("北栈智算");
    await review.locator("#matches a").first().click();
    await review.locator("details[open]").first().waitFor();
    assert(await fits());
    await review.locator(".review-bar [data-schedule]").click();
    assert(await review.locator("#schedule").isVisible());
    const primary = review.locator("#submit-setup"), alternate = review.locator("#alternate");
    const target = review.locator("#target"), secret = review.locator("#sign-key");
    const otp = review.locator("#code");
    const modalFits = async () => {
      assert(await review.locator("#schedule,.schedule-body").evaluateAll(nodes =>
        nodes.every(el=>el.scrollWidth<=el.clientWidth+1)));
      const box = await primary.boundingBox();
      assert(box && box.y+box.height <= 841);
      return box.y;
    };
    await target.waitFor();
    assert.match(await review.locator("#schedule-desc").innerText(), width===320 ? /管理员/ : /指数/);
    if (process.env.SHOTS) await review.screenshot({path:process.env.SHOTS+"/setup-"+width+".png"});
    const top = await modalFits();
    await review.selectOption("#channel","feishu");
    await target.fill("should-clear");
    await secret.fill("sensitive");
    await review.selectOption("#channel","weixin");
    assert.equal(await target.inputValue(),"");
    assert.equal(await secret.inputValue(),"");
    await target.fill("wrong");
    await review.fill("#at","14:00");
    await primary.click();
    assert.deepEqual(subscriptions.map(item=>item.name),["list"]);
    await review.fill("#at","18:30");
    await primary.click();
    await review.getByText("请检查接收凭据").waitFor();
    assert.equal(await target.inputValue(),"wrong");
    const fixtures = {
      weixin:"SCT0123456789", wecom:"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=fake-wecom",
      feishu:"https://open.feishu.cn/open-apis/bot/v2/hook/fake-feishu",
    };
    for (const [channel, token] of Object.entries(fixtures)) {
      await review.selectOption("#channel",channel);
      assert.equal(await modalFits(),top,"primary action moved when switching channels");
      await target.fill(token);
      if (channel==="feishu") await secret.fill("mockSecret");
      await primary.click();
      await otp.waitFor();
      assert.equal(await target.inputValue(),"");
      assert.equal(await secret.inputValue(),"");
      assert.deepEqual(subscriptions.at(-1),{name:"verify",data:{
        channel,at:"18:30",target:token,...(channel==="feishu"?{secret:"mockSecret"}:{}),
      }});
      if (channel==="wecom") assert.match(await review.locator("#verify-note").innerText(),/未确认/);
      await otp.fill("111111");
      await primary.click();
      await review.getByText("验证码错误").waitFor();
      await otp.fill("012345");
      await primary.click();
      await review.locator("#manage").waitFor();
      assert.deepEqual(subscriptions.at(-1),{name:"confirm",data:{channel,at:"18:30",code:"012345"}});
      assert.equal(await otp.inputValue(),"");
      await modalFits();
    }
    assert.equal(items.length,3);
    await review.locator("#replace").click();
    await review.locator("#replace-note").waitFor();
    await alternate.click();
    await review.fill("#at","19:40");
    await primary.click();
    await review.getByText("已保存推送设置。").waitFor();
    assert.deepEqual(subscriptions.at(-1),{name:"update",data:{channel:"feishu",at:"19:40",active:true}});
    await review.locator("#pause").click();
    await review.getByRole("button",{name:"恢复推送"}).waitFor();
    assert.equal(items.at(-1).active,0);
    await review.locator("#pause").click();
    await review.getByRole("button",{name:"暂停",exact:true}).waitFor();
    await review.locator("#remove").click();
    await alternate.click();
    assert.equal(items.length,3);
    await review.locator("#remove").click();
    await review.locator("#delete-note").waitFor();
    await primary.click();
    await target.waitFor();
    assert.deepEqual(subscriptions.at(-1),{name:"delete",data:{channel:"feishu"}});
    assert.equal(items.length,2);
    assert(!events.some(event=>/mockSecret|012345|sensitive|fake-/.test(event)));
    await target.fill("should-clear");
    await review.keyboard.press("Escape");
    await review.locator("#schedule").waitFor({ state:"hidden" });
    await review.waitForFunction(()=>!document.querySelector("#target").value);
    assert(await review.locator(".review-bar [data-schedule]").evaluate(el=>el===document.activeElement));
    offline = true;
    await review.locator(".review-bar [data-schedule]").click();
    await review.getByRole("button",{name:"重新连接"}).waitFor();
    offline = false;
    await primary.click();
    await review.locator("#manage").waitFor();
    await alternate.click();
    const total = subscriptions.length;
    for (const id of Object.keys(fixtures)) {
      await review.selectOption("#channel",id);
      await review.fill("#at","14:30");
      await primary.click();
      assert(await review.locator("#commands").isHidden());
      await review.fill("#at","18:30");
      await primary.click();
      assert((await review.locator("#send").innerText()).endsWith("--channel "+id+" --at 18:30 --send"));
      assert(!(await review.locator("#preview").innerText()).includes("--send"));
      await modalFits();
    }
    assert.equal(subscriptions.length,total);
    await review.keyboard.press("Escape");
    assert(await review.locator("#schedule").isHidden());
    for (const [index,file] of ["sample.html.txt","sample.md"].entries()) {
      const [dl] = await Promise.all([review.waitForEvent("download"),review.locator("a[download]").nth(index).click()]);
      assert.deepEqual(await readFile(await dl.path()), await readFile("public/review/"+file));
    }
    await review.locator("#continue").scrollIntoViewIfNeeded();
    await review.waitForTimeout(200);
    for (const event of ["open","download","read","schedule"]) assert(events.includes(event+".review.github"),event);
    assert.equal(events.filter(e=>e==="read.review.github").length,1);
    const [direct] = await Promise.all([context.waitForEvent("page"), page.locator(".daily-subscribe").click()]);
    await direct.locator("#schedule[open]").waitFor({timeout:6000});
    assert.equal(new URL(direct.url()).searchParams.get("utm_source"),"github");
    await direct.close();
    await page.goto(base+"/?template=ai");
    await page.locator('dialog[open] a[href^="/review/"]').waitFor();
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(width,"px / launch, AI, search, online subscription CRUD (mock), local CLI, downloads, telemetry: OK");
  }
  const privatePage = await browser.newPage();
  await privatePage.addInitScript(()=>Object.defineProperty(navigator,"doNotTrack",{value:"1"}));
  const requests = [];
  privatePage.on("request",req=>requests.push(req.url()));
  await privatePage.goto(base+"/review/?utm_source=github");
  assert.equal(await privatePage.locator('[data-step=signup]').getAttribute("href"),"https://quantdash.net/auth/register/");
  assert(!requests.some(url=>url.includes("/api/")));
  const gpc = await browser.newPage();
  await gpc.addInitScript(()=>Object.defineProperty(navigator,"globalPrivacyControl",{value:true}));
  const gpcEvents = [];
  gpc.on("request",req=>{ if (req.url().includes("lab-event")) gpcEvents.push(req.url()); });
  await gpc.goto(base+"/?utm_source=github");
  await gpc.goto(base+"/review/?utm_source=github");
  assert.equal(await gpc.locator("#privacy").isHidden(),true);
  assert.deepEqual(gpcEvents, []);
  const optOut = await browser.newPage();
  await optOut.goto(base+"/review/?utm_source=github");
  await optOut.locator("#privacy").click();
  await optOut.reload();
  assert.equal(await optOut.locator("#privacy").isHidden(), true);
  assert.equal(await optOut.locator('[data-step=signup]').getAttribute("href"),"https://quantdash.net/auth/register/");
  console.log("Opt-out, GPC and DNT: no tracking requests or registration tags");
} finally {
  await browser.close();
}
