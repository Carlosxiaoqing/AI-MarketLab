// Exercise a built Pages site on loopback. Block every off-site request.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const base = "http://127.0.0.1:8788";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  for (const width of [1280, 390, 320]) {
    const context = await browser.newContext({ viewport:{width,height:840},acceptDownloads:true });
    const events = [], unexpected = [], errors = [];
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== base) return route.abort();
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
    assert.equal(await review.locator("input[type=password]").count(),0);
    const fits = () => review.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
    if (process.env.SHOTS) await review.screenshot({path:process.env.SHOTS+"/review-"+width+".png"});
    assert(await fits(), "horizontal overflow at " + width);
    await review.locator("#query").fill("北栈智算");
    await review.locator("#matches a").first().click();
    await review.locator("details[open]").first().waitFor();
    assert(await fits());
    await review.locator(".review-bar [data-schedule]").click();
    assert(await review.locator("#schedule").isVisible());
    for (const id of ["weixin","wecom","feishu"]) {
      await review.selectOption("#channel",id);
      await review.fill("#at","14:30");
      await review.locator("#setup button").click();
      assert(await review.locator("#commands").isHidden());
      await review.fill("#at","18:30");
      await review.locator("#setup button").click();
      assert((await review.locator("#send").innerText()).endsWith("--channel "+id+" --at 18:30 --send"));
      assert(!(await review.locator("#preview").innerText()).includes("--send"));
      assert(await review.locator("#schedule").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
    if (process.env.SHOTS) await review.screenshot({path:process.env.SHOTS+"/setup-"+width+".png"});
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
    await page.goto(base+"/?template=ai");
    await page.locator('dialog[open] a[href^="/review/"]').waitFor();
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(width,"px / launch, AI, search, dialog, validation, downloads, telemetry: OK");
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
