// Run against the local Pages preview. Never send a key, run Python, or contact an upstream.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const base = "http://127.0.0.1:8788";
const shots = process.env.SHOTS;
if (shots) await mkdir(shots, { recursive: true });

async function checkWorkspace(browser, width) {
  const context = await browser.newContext({
    viewport: { width, height: 840 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  try {
    const unexpected = [], errors = [];
    await context.route("**/*", route => {
      const { origin, pathname } = new URL(route.request().url());
      if (origin !== base) return route.abort();
      if (pathname === "/api/skill-channels") return route.fulfill({ json: { tencent: {}, clawhub: {} } });
      if (pathname === "/api/config") return route.fulfill({ json: { icpRecord: "" } });
      if (pathname === "/api/lab-event") return route.fulfill({ status: 204 });
      if (pathname.startsWith("/api/") || pathname.endsWith("/http")) {
        unexpected.push(pathname);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6500);
    page.on("pageerror", err => errors.push(err.message));
    const button = (scope, name) => scope.getByRole("button", { name, exact: true });
    const dialog = name => page.getByRole("dialog", { name, exact: true });
    const focused = el => el.evaluate(node => document.activeElement === node);
    const escape = async panel => {
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden" });
    };
    const inspect = async name => {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const overflow = await page.evaluate(() => {
        // Tables, code blocks and carousels can scroll inside the viewport.
        const roots = [document.documentElement, ...document.querySelectorAll('dialog[open], [role="dialog"]')];
        return roots.filter(el => el.scrollWidth > el.clientWidth + 1)
          .map(el => [el.getAttribute("aria-label") || el.tagName, el.scrollWidth, el.clientWidth]);
      });
      assert.deepEqual(overflow, [], name + " overflow at " + width);
      if (shots) await page.screenshot({ path: join(shots, "workspace-" + name + "-" + width + ".png") });
    };

    await page.goto(base + "/");
    const nav = page.getByRole("navigation", { name: "主要功能" });
    const strategy = button(nav, "策略练习");
    const experiment = page.getByRole("region", { name: "双均线实验" });
    await experiment.waitFor();
    await inspect("strategy");

    const slider = experiment.getByRole("slider", { name: "逐日查看模拟行情" });
    await slider.press("Home");
    assert.match(await slider.getAttribute("aria-valuetext"), /第 1 日，收盘 23\.55，MA5 —，MA20 —/);
    await slider.press("ArrowRight");
    assert.equal(await slider.getAttribute("aria-valuenow"), "2");
    await slider.press("End");
    assert.equal(await slider.getAttribute("aria-valuenow"), "30");
    await button(experiment, "10 日").click();
    assert.match(await slider.getAttribute("aria-valuetext"), /MA10 /);
    const candles = button(experiment, "K 线图");
    const bars = slider.locator("svg rect");
    const volumeCount = await bars.count();
    await candles.click();
    assert.equal(await candles.getAttribute("aria-pressed"), "true");
    assert.equal(await bars.count(), volumeCount + 30);
    await slider.press("End");
    await slider.press("ArrowLeft");
    assert.equal(await slider.getAttribute("aria-valuenow"), "29");
    await inspect("candles");
    await slider.press("Escape");
    assert.equal(await slider.getAttribute("aria-valuenow"), "30");
    await candles.click();
    assert.equal(await candles.getAttribute("aria-pressed"), "false");
    assert.equal(await bars.count(), volumeCount);

    const initialURL = page.url();
    await strategy.press("ArrowRight");
    assert(await focused(button(nav, "AI + Python")));
    await page.keyboard.press("ArrowRight");
    assert(await focused(button(nav, "行情数据")));
    await page.keyboard.press("End");
    assert(await focused(button(nav, "模板中心")));
    await page.keyboard.press("Home");
    assert(await focused(strategy));
    assert.equal(page.url(), initialURL);
    assert.equal(await strategy.getAttribute("aria-pressed"), "true");
    assert(await experiment.isVisible());

    const launcher = button(page, "搜索策略、工具或模板");
    const finder = dialog("搜索策略与工具");
    const search = finder.getByRole("combobox");
    async function find(query) {
      await launcher.focus();
      await page.keyboard.press("Control+k");
      await search.waitFor();
      assert(await focused(search));
      await search.fill(query);
    }
    await find("no-matching-tool-999");
    await finder.getByRole("status").filter({ hasText: "没有匹配结果" }).waitFor();
    assert.equal(await finder.getByRole("option").count(), 0);
    assert.equal(await search.getAttribute("aria-activedescendant"), null);
    await escape(finder);
    assert(await focused(launcher), "Escape should return focus to the search trigger");

    await find("股票筛选");
    await search.press("Enter");
    const research = dialog("研究工具");
    await research.getByRole("heading", { name: "股票筛选", exact: true }).waitFor();
    await research.getByLabel("最低涨跌幅").fill("4");
    assert.equal(await research.locator("tbody tr").count(), 1);
    await inspect("screener");
    const bind = button(research, "绑定个人 Key");
    await bind.click();
    const keyField = page.locator("#quantdash-api-key");
    await keyField.waitFor();
    await button(page, "验证并保存").click();
    assert(await focused(keyField));
    await escape(keyField);
    await research.waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "绑定个人 Key");
    assert.equal(await research.getByLabel("最低涨跌幅").inputValue(), "4");
    await escape(research);

    await find("策略回测");
    await search.press("ArrowDown");
    const option = finder.getByRole("option", { selected: true });
    assert.equal(await search.getAttribute("aria-activedescendant"), await option.getAttribute("id"));
    assert.match(await option.innerText(), /双均线金叉死叉/);
    await inspect("finder");
    await search.press("Enter");
    const backtest = dialog("策略教学回测");
    await backtest.getByRole("heading", { name: "双均线金叉死叉", exact: true }).waitFor();
    await inspect("backtest");
    await escape(backtest);

    const header = page.getByRole("banner");
    for (const [name, panel] of [
      ["设置行情 Key", page.locator("#quantdash-api-key")],
      ["新手指南", page.getByRole("dialog").filter({ hasText: /新手|指引|指南/ })],
    ]) {
      const trigger = button(header, name);
      if (await trigger.isVisible()) await trigger.click();
      else {
        await find(name);
        await search.press("Enter");
      }
      await panel.waitFor();
      await inspect(name === "新手指南" ? "guide" : "key");
      await escape(panel);
      assert.equal(await page.getByRole("dialog").count(), 0);
    }

    for (const [name, route, panel] of [
      ["AI + Python", "python", page.locator("#code-drawer")],
      ["行情数据", "market", page.locator("#market-chart")],
      ["小工具", "tools", page.getByRole("heading", { name: "小工具", exact: true })],
      ["策略练习", "strategy", experiment],
    ]) {
      const target = button(nav, name);
      await target.press("Enter");
      await panel.waitFor();
      assert.equal(await target.getAttribute("aria-pressed"), "true");
      assert.equal(new URL(page.url()).hash.split("?")[0], "#/" + route);
      if (route === "market") {
        await page.getByText(/连接行情后显示报价/).waitFor();
        const interval = page.getByRole("group",{name:"行情周期"});
        assert(await interval.evaluate(e => e.scrollWidth <= e.clientWidth+1));
        await button(interval, "周k").click();
        assert.equal(await button(interval, "周k").getAttribute("aria-pressed"), "true");
      }
      await inspect(route === "strategy" ? "return" : route);
    }
    assert.deepEqual(unexpected, [], "Unexpected API access");
    assert.deepEqual(errors, [], "Uncaught browser errors");
    console.log(width, "px / workspaces, keyboard, chart, search, dialogs: OK");
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  for (const width of [1280, 960, 390, 320]) await checkWorkspace(browser, width);
} finally {
  await browser.close();
}
