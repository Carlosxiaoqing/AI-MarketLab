import { chromium } from "playwright";
import assert from "node:assert/strict";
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
            timestamp: [1767211200000],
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
    await page.goto(base + "/?template=drawdown&utm_source=csdn#private");
    const dialog = page.locator("dialog");
    await dialog.waitFor();
    await dialog.getByText("分享模板").click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
      "https://quantdash-marketlab.pages.dev/?template=drawdown");
    assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    await dialog.getByText("载入 Python 工作台").click();
    await page.getByText("运行代码", { exact: true }).click();
    await page
      .getByText("运行完成", { exact: true })
      .first()
      .waitFor({ timeout: 120000 });
    assert((await page.locator("body").innerText()).includes("drawdown_pct"));
    assert.equal(calls.length, 0);
    const signup = new URL(await page.getByText("注册并获取行情 Key").getAttribute("href"));
    assert.equal(signup.origin + signup.pathname, "https://quantdash.net/auth/register/");
    assert.equal(signup.searchParams.get("utm_content"), "csdn");
    assert.equal(signup.searchParams.get("utm_campaign"), "drawdown");
    assert(!signup.href.includes("private"));
    assert(events.includes("run.drawdown.csdn"));
    await page.getByText("模板中心", { exact: true }).click();
    await dialog.getByText("API 调试").click();
    await dialog.getByText("设置 Key 后查询").click();
    await page.locator("#quantdash-api-key").fill("test-only-key");
    await page.locator("#quantdash-api-key").press("Enter");
    await dialog.getByText("运行查询").click();
    await dialog.getByText(/1 条 ·/).waitFor();
    await dialog.getByText("分享模板").click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
      "https://quantdash-marketlab.pages.dev/?template=api");
    assert(events.includes("query.api.csdn"));
    assert(calls.some((url) => url.includes("/v1/klines?")));
    await dialog.getByText("Python", { exact: true }).click();
    assert(
      !(await dialog.locator("pre").innerText()).includes("test-only-key"),
    );
    await page.route("**/api/market/http", route => route.fulfill({ json: { status: 403, body: "" } }));
    await dialog.getByLabel("证券代码").fill("00700.HK");
    await dialog.getByText("运行查询").click();
    const warning = dialog.getByRole("alert");
    await warning.waitFor();
    assert.match(await warning.innerText(), /00700.HK.*1d/);
    assert.equal(await warning.getByRole("link").getAttribute("href"), "https://quantdash.net/pricing/");
    assert.equal(events.filter(e => e === "query.api.csdn").length, 1);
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
