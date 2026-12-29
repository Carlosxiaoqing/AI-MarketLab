import { chromium } from "playwright";
import assert from "node:assert/strict";
async function verifyTemplateLayout(dialog) {
  const share = dialog.getByRole("button", { name: "分享模板", exact: true });
  const load = dialog.getByRole("button", { name: "载入 Python 工作台", exact: true });
  const switchToLive = dialog.getByRole("button", {name:"换成真实行情",exact:true});
  const buttons = [share, load, switchToLive];
  const centers = () => Promise.all(buttons.map(button => button.evaluate(el => {
    const {x, y, width, height} = el.getBoundingClientRect();
    const cx = x + width/2, cy = y + height/2;
    return {cx, cy, clickable: el.contains(document.elementFromPoint(cx, cy))};
  })));
  const copy = dialog.getByRole("button", {name:"复制代码", exact:true});
  const copyBounds = await copy.boundingBox();
  const positions = await centers();
  assert(positions.every(p => p.clickable));
  const choices = dialog.getByRole("group", {name:"选择场景模板"});
  const charts = new Set();
  for (const [key, title, indicator] of [
    ["average", "双均线", "MA10"],
    ["volume", "成交量观察", "量比"],
    ["drawdown", "回撤分析", "回撤"],
    ["returns", "收益分布", "频数"],
    ["strategy", "策略练习", "策略净值"],
    ["export", "导出表格", "demo.xlsx"],
  ]) {
    await choices.getByText(title, {exact:true}).click();
    assert.deepEqual(await copy.boundingBox(), copyBounds, title + " copy position changed");
    const preview = dialog.locator('[data-preview="' + key + '"]');
    assert((await preview.innerText()).includes(indicator), key + " should display its computation");
    if (key !== "export") {
      const slider = preview.getByRole("slider");
      await slider.press("Home");
      assert.equal(await slider.getAttribute("aria-valuenow"), "1");
      await slider.press("End");
      const svg = await slider.locator("svg").innerHTML();
      assert(!svg.includes("NaN"));
      charts.add(svg);
    } else {
      assert.equal(await preview.locator("tbody tr").count(), 30);
    }
    await dialog.locator(".studio-body").evaluate(el => el.scrollTop = el.scrollHeight);
    assert.deepEqual(await centers(), positions, title + " actions moved while scrolling");
    await share.click();
    assert.equal(await dialog.evaluate(() => navigator.clipboard.readText()),
      "https://quantdash-marketlab.pages.dev/?template=" + (key === "average" ? "average10" : key));
    assert.deepEqual(await centers(), positions, title + " actions moved after sharing");
    assert(await dialog.locator(".studio-body").evaluate(el => el.scrollWidth <= el.clientWidth+1));
    await preview.getByText("原始 K 线", {exact:true}).click();
    await preview.getByRole("slider", {name:"选择 K 线"}).waitFor();
    assert.deepEqual(await centers(), positions, title + " actions moved in raw data view");
  }
  assert.equal(charts.size, 5, "each analysis must render its own result");
  await choices.getByText("双均线", {exact:true}).click();
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const base = process.env.MARKETLAB_URL || "http://127.0.0.1:8788";
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname))
  throw Error("Use a local build");
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    page.setDefaultTimeout(15000);
    const calls = [];
    const pythonFiles = [];
    page.context().on("request", req => {
      if (new URL(req.url()).pathname.startsWith("/python/")) pythonFiles.push(req.url());
    });
    const events = [];
    page.on("request", req => {
      if (req.url().endsWith("/api/lab-event")) events.push(req.postData());
    });
    await page.route("**/api/market/http", async (route) => {
      const body = route.request().postDataJSON();
      calls.push(body.url);
      const data = body.url.includes("/quotes")
        ? [
            {
              symbol: "600519.SH",
              last_price: 13,
              prev_close: 12,
              timestamp: 1767211200000,
            },
          ]
        : {
            timestamp: [1794153600000],
            open: [12],
            high: [15],
            low: [10],
            close: [13],
            volume: [200],
          };
      await route.fulfill({
        json: {
          status: 200,
          body: Buffer.from(JSON.stringify({ data })).toString("base64"),
        },
      });
    });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const dialog = page.locator("dialog");
    await page.goto(base);
    await page.getByText("运行示例", { exact:true }).click();
    await page.getByText(/^MA20/).first().waitFor();
    await page.getByText("10 日", { exact:true }).first().click();
    await page.getByText("查看 Python", {exact:true}).click();
    assert.match(await dialog.locator("pre").innerText(), /rolling\(10\)/);
    await dialog.getByText("分享模板").click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
      "https://quantdash-marketlab.pages.dev/?template=average10");
    await verifyTemplateLayout(dialog);
    await dialog.getByText("换成真实行情").click();
    const bounds = await dialog.boundingBox();
    assert.equal(await dialog.locator("tbody").count(), 0);
    await dialog.getByRole("button", {name:"模拟数据", exact:true}).click();
    await dialog.getByText(/30 根模拟日线/).waitFor();
    assert.equal(await dialog.getByLabel("证券代码").count(),0);
    assert.deepEqual(await dialog.boundingBox(),bounds);
    const chart = dialog.getByRole("slider", {name:"选择 K 线"});
    await chart.press("Home");
    assert.match(await chart.getAttribute("aria-valuetext"), /2025-01-01 08:00:00 收盘 23.55/);
    await chart.press("End");
    assert.equal(await chart.getAttribute("aria-valuenow"), "30");
    await dialog.locator("select").first().selectOption("quotes");
    assert.equal(await dialog.locator("tbody td").first().textContent(), "2025-01-30 08:00:00");
    await dialog.getByText("JSON", {exact:true}).click();
    assert.match(await dialog.locator("pre").innerText(), /DEMO/);
    assert(await dialog.locator("footer").evaluate(el => el.getBoundingClientRect().bottom <= innerHeight+1));
    await dialog.getByText("AI 工具").click();
    assert.equal(await dialog.locator("select option").count(), 12);
    assert.deepEqual(await dialog.boundingBox(),bounds);
    await dialog.getByText("场景模板").click();
    assert.deepEqual(await dialog.boundingBox(),bounds);
    assert.equal(calls.length, 0);
    await page.goto(base + "/?template=drawdown&utm_source=csdn#private");

    await dialog.waitFor();
    await dialog.getByText("分享模板").click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
      "https://quantdash-marketlab.pages.dev/?template=drawdown");
    assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    await dialog.getByText("载入 Python 工作台").click();
    assert.equal(pythonFiles.length, 0);
    await page.getByText("运行代码", { exact: true }).click();
    await page
      .getByText("运行完成", { exact: true })
      .first()
      .waitFor({ timeout: 120000 });
    assert((await page.locator("body").innerText()).includes("drawdown_pct"));
    assert.equal(calls.length, 0);
    assert(pythonFiles.some(url => url.includes("/pandas-")));
    assert(!pythonFiles.some(url => /\/(scipy|statsmodels|scikit_learn|matplotlib)-/.test(url)));
    const signup = new URL(await page.getByText("注册并获取行情 Key").getAttribute("href"));
    assert.equal(signup.origin + signup.pathname, "https://quantdash.net/auth/register/");
    assert.equal(signup.searchParams.get("utm_content"), "csdn");
    assert.equal(signup.searchParams.get("utm_campaign"), "drawdown");
    assert(!signup.href.includes("private"));
    assert(events.includes("run.drawdown.csdn"));
    await page.getByText("模板中心", { exact: true }).click();
    await dialog.getByText("API 调试").click();
    await dialog.getByRole("button",{name:"真实查询",exact:true}).click();
    assert.equal(await dialog.locator("tbody").count(),0);
    await dialog.getByLabel("证券代码").fill("000001.SZ");
    await dialog.getByRole("button", { name: "绑定个人 Key", exact:true }).click();
    await page.locator("#quantdash-api-key").fill("test-only-key");
    await page.locator("#quantdash-api-key").press("Enter");
    assert.equal(await dialog.getByLabel("证券代码").inputValue(), "000001.SZ");
    assert(!calls.some(url => url.includes("000001.SZ")));
    await dialog.getByText("运行查询").click();
    await dialog.getByText(/1 条 ·/).waitFor();
    assert.equal(await dialog.locator("tbody td").first().textContent(), "2026-11-09 00:00:00");
    assert.equal(await dialog.locator("tbody td").nth(1).innerText(), "1794153600000");
    assert.match(await chart.getAttribute("aria-valuetext"), /收盘 13.00/);
    await dialog.getByText("分享模板").click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
      "https://quantdash-marketlab.pages.dev/?template=api");
    assert(events.includes("query.api.csdn"));
    assert(calls.some((url) => url.includes("/v1/klines?")));
    await dialog.getByText("Python", { exact: true }).click();
    assert(
      !(await dialog.locator("pre").innerText()).includes("test-only-key"),
    );
    await dialog.getByText(/载入查询结果/).click();
    await page.waitForFunction(() => Array.from(document.querySelectorAll("#code-drawer textarea")).some(el => el.value.includes("真实行情 · 000001.SZ")));
    const code = await page.locator("#code-drawer textarea").last().inputValue();
    assert.match(code, /真实行情 · 000001.SZ/);
    assert(!code.includes("test-only-key"));
    await page.getByText("运行代码", { exact:true }).click();
    await page.getByText(/2026-11-09 00:00:00/).last().waitFor({timeout:60000});
    await page.getByText("模板中心", { exact: true }).click();
    await dialog.getByText("API 调试").click();
    await page.route("**/api/market/http", route => route.fulfill({ json: { status: 403, body: "" } }));
    await dialog.getByLabel("证券代码").fill("00700.HK");
    await dialog.getByText("运行查询").click();
    const warning = dialog.getByRole("alert");
    await warning.waitFor();
    assert.match(await warning.innerText(), /00700.HK.*1d/);
    assert.equal(await warning.getByRole("link").getAttribute("href"), "https://quantdash.net/pricing/");
    assert.equal(events.filter(e => e === "query.api.csdn").length, 1);
    assert(events.includes("verified.key.csdn"));
    assert(events.includes("denied.api.csdn"));
    const beforeSwitch = events.length;
    await warning.getByText("切换到单只 A 股日线").click();
    await warning.waitFor({state:"hidden"});
    assert.equal(await dialog.getByLabel("证券代码").inputValue(), "600519.SH");
    assert.equal(events.length, beforeSwitch);
    await dialog.getByText("运行查询").click();
    await warning.getByText("试用双均线模板").click();
    await dialog.getByText("载入 Python 工作台").waitFor();
    await warning.waitFor({state:"hidden"});
    await dialog.getByLabel("关闭模板中心").click();
    const check = page.getByRole("checkbox", { name: /允许这段代码/ });
    assert.equal(await check.isChecked(), false);
    await check.check();
    await page.locator("#code-drawer textarea").last().fill("print(2)");
    assert.equal(await check.isChecked(), false);
    console.log(width, "passed");
    await page.close();
  }
} finally {
  await browser.close();
}
