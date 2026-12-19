import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const base = "http://127.0.0.1:" + (process.env.RESEARCH_PORT || 8788) + "/";
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    page.setDefaultTimeout(9000);
    const requests = [];
    const badEvents = [];
    page.on("response", (r) => {
      if (r.url().endsWith("/api/lab-event") && r.status() !== 200)
        badEvents.push(r.status());
    });
    let status = 200;
    await page.route("**/api/market/http", async (route) => {
      const body = route.request().postDataJSON();
      assert.equal(body.headers["X-API-Key"], "test-research-only");
      requests.push(body.url);
      const data = body.url.includes("/quotes")
        ? [
            {
              symbol: "600519.SH",
              timestamp: 1794153600000,
              last_price: 13,
              prev_close: 12,
            },
          ]
        : {
            timestamp: [1794153600000],
            open: [10],
            close: [11],
            high: [12],
            low: [9],
            volume: [150],
            amount: [1690],
          };
      await route.fulfill({
        json: {
          status,
          body: Buffer.from(JSON.stringify({ data })).toString("base64"),
        },
      });
    });
    const dialog = page.locator("dialog");
    const button = (name) => dialog.getByRole("button", { name, exact: true });
    const change = async (id, title) => {
      const bounds = await dialog.boundingBox();
      if (width < 768) await dialog.getByLabel("切换工具").selectOption(id);
      else await button(title).click();
      await dialog.getByRole("heading", { name: title, exact: true }).waitFor();
      assert.deepEqual(await dialog.boundingBox(),bounds);
    };
    await page.goto(base + "?tool=migration&case=hk&key=ignored");
    await button("复制适配器代码").click();
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    assert.match(await copied(), /q.stock_hk_hist\(symbol="00700"/);
    await change("indicators", "技术指标");
    await button("RSI").click();
    await button("分享案例").click();
    assert.equal(
      await copied(),
      "https://quantdash-marketlab.pages.dev/?tool=indicators&case=RSI",
    );
    await change("cases", "策略案例");
    await button("最大回撤").click();
    await button("分享案例").click();
    assert.equal(
      await copied(),
      "https://quantdash-marketlab.pages.dev/?tool=cases&case=risk",
    );
    await change("download", "数据导出");
    const download = async () => {
      const pending = page.waitForEvent("download");
      await button("下载 CSV").click();
      const file = await pending;
      return fs.readFile(await file.path(), "utf8");
    };
    assert.match(await download(), /DEMO,2025-01-01 15:00:00/);
    await change("screener", "股票筛选");
    await dialog.getByLabel("最低涨跌幅").fill("4");
    assert.equal(await dialog.locator("tbody tr").count(), 1);
    assert.equal(requests.length, 0);
    await button("绑定个人 Key").click();
    await page.locator("#quantdash-api-key").fill("test-research-only");
    await page.locator("#quantdash-api-key").press("Enter");
    await button("查询真实行情").waitFor();
    assert.equal(requests.length, 1);
    await button("查询真实行情").click();
    await dialog.getByText(/缺少可计算的快照/).waitFor();
    assert.equal(await dialog.locator("tbody tr").count(), 1);
    await change("access", "权限与额度");
    for (const [s, pattern] of [
      [403, /无权/],
      [429, /重试/],
      [200, /请求通过/],
    ]) {
      status = s;
      await button("发送测试请求").click();
      await dialog.getByRole("alert").filter({ hasText: pattern }).waitFor();
    }
    await change("download", "数据导出");
    await button("查询真实行情").click();
    await dialog.getByText(/真实行情 · 600519/).waitFor();
    assert.match(await download(), /600519.SH,2026-11-09 00:00:00/);
    await button("载入 Excel 导出脚本").click();
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll("#code-drawer textarea")).some((x) =>
        x.value.includes("600519.SH.xlsx"),
      ),
    );
    const code = await page
      .locator("#code-drawer textarea")
      .last()
      .inputValue();
    assert(!code.includes("test-research-only"));
    if (width === 390) {
      await page.getByText("运行代码", { exact: true }).click();
      await page
        .getByText("运行完成", { exact: true })
        .first()
        .waitFor({ timeout: 90000 });
      await page
        .getByText(/600519\.SH\.xlsx/)
        .last()
        .waitFor();
    }
    assert.deepEqual(badEvents, []);
    console.log(width, "passed");
    await page.close();
  }
} finally {
  await browser.close();
}
