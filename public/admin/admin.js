"use strict";
const byId = id => document.getElementById(id);
const names = {
  guide:"新手引导", key:"行情 Key 设置", home:"量研台首页", practice:"策略练习", python:"Python 工作台", market:"行情数据", tools:"小工具", unusual:"异动空间",
  finder:"站内搜索", backtest:"策略回测", review:"每日复盘", ai:"AI 工具", api:"API 调试", migration:"AKShare 迁移",
  indicators:"技术指标", cases:"策略案例", screener:"股票筛选", download:"数据导出", access:"权限与额度",
  average:"双均线", returns:"收益分布", volume:"成交量观察", strategy:"策略练习模板", drawdown:"回撤分析", export:"导出表格",
};
const sources = {csdn:"CSDN", zhihu:"知乎", tencent:"腾讯", juejin:"掘金", blog:"博客", github:"GitHub", direct:"直接 / 未识别"};
const channels = {feishu:"飞书", weixin:"个人微信", wecom:"企业微信"};
const trialStates = {queued:"待发送", sent:"已受理", unknown:"结果未知", rejected:"已拒绝", cancelled:"已取消", expired:"已过期"};
const trialClock = new Intl.DateTimeFormat("zh-CN", {
  timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23",
});
const trialTime = ms => Number.isFinite(ms) && ms > 0 ? trialClock.format(ms) : "—";
const clock = new Intl.DateTimeFormat("zh-CN", {timeZone:"Asia/Shanghai",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const time = ms => ms ? clock.format(new Date(Number(ms))) : "—";
const fmt = value => value.toLocaleString("zh-CN");
const sum = (rows, when = () => true) => rows.reduce((acc, row) => acc + (when(row) ? Number(row.n) : 0), 0);
const count = (rows, action, page) => sum(rows, r => r.action === action && (!page || r.page === page));
const market = rows => count(rows, "success", "market") + count(rows, "query");
const grouped = (rows, field) => {
  const result = new Map();
  for (const row of rows) {
    if (!result.has(row[field])) result.set(row[field], []);
    result.get(row[field]).push(row);
  }
  return Array.from(result).sort((a,b) => sum(b[1]) - sum(a[1]));
};
const login = byId("login"), dashboard = byId("dashboard"), password = byId("password");
const period = byId("days"), file = byId("file"), dialog = byId("confirm");
let today = "", currentPeriod = 7, pendingReport = "", busy = false;

function element(tag, text) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  return el;
}
function status(text = "", error = false, id = "status") {
  const node = byId(id);
  node.textContent = text;
  node.classList.toggle("error", error);
  node.classList.toggle("loading", text === "正在处理…");
}
function empty(node, message) {
  const p = element("p", message);
  p.className = "empty";
  node.replaceChildren(p);
}
function table(id, title, labels, rows) {
  const target = byId(id);
  if (!rows.length) return empty(target, "暂无" + title + "记录");
  const scroll = element("div"), t = element("table");
  scroll.className = "scroll";
  scroll.tabIndex = 0;
  scroll.setAttribute("role","region");
  scroll.setAttribute("aria-label",title);
  const headings = t.createTHead().insertRow();
  for (const label of labels) {
    const th = element("th", label);
    th.scope = "col";
    headings.append(th);
  }
  const body = t.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const v of values) row.append(element("td", typeof v === "number" ? fmt(v) : v));
  }
  scroll.append(t);
  target.replaceChildren(scroll);
}
function breakdown(label, rows) {
  return [label, count(rows,"open","home"),count(rows,"open","review"),market(rows),count(rows,"success","python"),count(rows,"signup")];
}
function renderUsage({metrics, start}) {
  const stats = byId("stats");
  stats.replaceChildren();
  for (const [label, value] of [
    ["首页访问",count(metrics,"open","home")], ["打开复盘",count(metrics,"open","review")],
    ["到达复盘末尾",count(metrics,"read","review")], ["行情查询成功",market(metrics)],
    ["Python 运行成功",count(metrics,"success","python")], ["注册外跳",count(metrics,"signup")],
  ]) {
    const item = element("dl");
    item.append(element("dt", label),element("dd", fmt(value)));
    stats.append(item);
  }
  const dayRows = new Map(grouped(metrics, "d"));
  const dates = Array.from({length:currentPeriod}, (_, i) => {
    const d = new Date(Date.parse(start + "T00:00:00Z") + i*86400000).toISOString().slice(0,10);
    return breakdown(d, dayRows.get(d) || []);
  });
  const trend = byId("trend");
  const high = Math.max(...dates.map(row=>row[1]));
  if (!high) empty(trend, "所选日期内没有首页访问记录");
  else {
    const bars = element("div"), caption = element("div");
    bars.className = "bars";
    bars.setAttribute("aria-hidden","true");
    for (const [d,n] of dates) {
      const bar = element("span"), fill = element("i");
      bar.title = d + " · " + fmt(n) + " 次";
      fill.style.height = (n ? Math.max(2, 100*n/high) : 0) + "%";
      bar.append(fill);
      bars.append(bar);
    }
    caption.className = "line";
    caption.append(element("span",start), element("span","峰值 " + fmt(high) + " 次"));
    if (start !== today) caption.append(element("span",today));
    trend.replaceChildren(bars, caption);
  }
  const cols = ["首页","复盘","行情成功","Python 成功","注册外跳"];
  table("daily","每日统计",["日期",...cols],metrics.length ? dates.reverse() : []);
  table("sources","访问来源",["来源",...cols],grouped(metrics,"source").map(([s,rows])=>breakdown(sources[s] || s,rows)));
  table("features","功能使用",["功能","打开","载入","运行成功","行情成功","权限不足","注册外跳","Key 验证通过","下载","安装入口点击"],
    grouped(metrics,"page").map(([k,rows])=>[names[k] || k,count(rows,"open"),count(rows,"load"),
      k==="python" ? count(rows,"success") : count(rows,"run"),market(rows),count(rows,"denied"),
      count(rows,"signup"),count(rows,"verified"),count(rows,"download"),count(rows,"install")]));
  const review = metrics.filter(row => row.page === "review");
  table("subscriptionActions","订阅操作",["网页确认","更换接收方","生成本地命令","旧版未分类"],
    [[...["confirm","replace","command","schedule"].map(action=>count(review, action))]]);
}
function renderDelivery({queues, deliveries, nextAlarm}) {
  status("当前启用 " + fmt(sum(queues, q => q.active === 1)) + " 条 · 暂停 " +
    fmt(sum(queues, q => q.active === 0)) + " 条", false, "active");
  status(nextAlarm ? "下次服务检查 " + time(nextAlarm) + "（北京时间，含会话清理）。" : "尚无计划检查。", false, "alarm");
  table("queues","订阅",["渠道","启用","暂停","最近待推送"],grouped(queues,"channel").map(([ch,rows]) => {
    const active = rows.find(q => q.active === 1);
    return [channels[ch] || ch,active?.n || 0,sum(rows,q=>q.active === 0),time(active?.due)];
  }));
  table("deliveries","投递",["渠道","已受理","结果未知","拒绝","无数据"],grouped(deliveries,"channel").map(([ch,rows]) =>
    [channels[ch] || ch,...["sent","unknown","rejected","no_data"].map(s=>sum(rows,r=>r.state===s))]));
}
function renderTrials(trials) {
  const rows = Array.isArray(trials) ? trials.slice(0,30) : [];
  table("trials","定时试推",["试推编号","渠道","状态","计划时间","结果时间"],
    rows.map(({id,channel,state,due,updated}) => [id,channels[channel] || channel,
      trialStates[state] || "结果未知",trialTime(due),state === "queued" ? "—" : trialTime(updated)]));
}
function renderReport(report) {
  const valid = report && report.d === today;
  status(today + " · 北京时间", false, "today");
  status(valid ? report.mode === "official" ? "已发布正式版摘要" : "已生成指数摘要" : "今日尚无可用摘要。", false, "mode");
  byId("summary").textContent = valid ? report.content : "";
  byId("summary").hidden = !valid;
}
function clearFile() {
  pendingReport = "";
  file.value = "";
  byId("confirm-message").textContent = "";
  if (dialog.open) dialog.close();
}
function lock() {
  clearFile();
  password.value = "";
  byId("logout").hidden = dashboard.hidden = true;
  login.hidden = false;
  today = "";
  for (const id of ["stats","range","trend","daily","sources","features","queues","active","alarm",
    "deliveries","trials","today","mode","summary","automatic","receipt"]) byId(id).replaceChildren();
}
async function post(op, body) {
  const response = await fetch("/api/admin/" + op, {
    method:"POST", credentials:"same-origin", cache:"no-store", redirect:"error",
    headers:{"Content-Type":"application/json","X-QuantDash-Client":"lab"},
    body:JSON.stringify(body), signal:AbortSignal.timeout(25000),
  });
  const data = await response.json().catch(()=>null);
  if (!response.ok || !data) {
    if (response.status === 401) lock();
    throw new Error(data?.error || "暂时无法连接管理服务。");
  }
  return data;
}
async function load() {
  const days = Number(period.value);
  const data = await post("dashboard",{days});
  if (!Array.isArray(data.metrics) || !Array.isArray(data.queues) || !Array.isArray(data.deliveries))
    throw new Error("统计数据未完整返回，请刷新。");
  currentPeriod = days;
  if (today !== data.today) { clearFile(); status("",false,"receipt"); }
  today = data.today;
  status((data.start === today ? today : data.start + " 至 " + today) + " · 北京时间", false, "range");
  renderUsage(data);
  renderDelivery(data);
  renderTrials(data.trials);
  renderReport(data.report);
  status(data.automatic ? "已配置自动取数。没有正式版时，任务将尝试获取收盘指数摘要。" :
    "尚未配置自动取数。请在计划发送前上传当日正式版。",false,"automatic");
  dashboard.hidden = byId("logout").hidden = false;
  login.hidden = true;
  status();
}
async function run(work, operation = "") {
  if (busy) return;
  busy = true;
  const controls = document.querySelectorAll("button, input, select");
  for (const c of controls) c.disabled = true;
  status("正在处理…");
  try {
    await work();
  } catch (error) {
    if (operation === "initial" && dashboard.hidden) lock();
    const initial = operation === "initial" && error.message === "请先登录。";
    const upload = operation === "publish" && !dashboard.hidden;
    const message = error.name === "TimeoutError" || error.name === "TypeError"
      ? "网络连接失败，请刷新确认状态。" : error.message;
    status();
    status(initial ? "" : message, !initial, upload ? "receipt" : "status");
    period.value = String(currentPeriod);
  } finally {
    busy = false;
    for (const c of controls) c.disabled = false;
    if (!login.hidden) password.focus();
  }
}
login.addEventListener("submit", event => {
  event.preventDefault();
  run(async () => {
    const result = post("login",{user:"admin",password:password.value});
    password.value = "";
    await result;
    await load();
  });
});
byId("refresh").onclick = period.onchange = () => run(load);
byId("logout").onclick = () => run(async () => {
  await post("logout",{});
  lock();
  status("已退出登录。");
});
byId("upload").addEventListener("submit", async event => {
  event.preventDefault();
  const selected = file.files[0];
  if (!selected || busy) return;
  status("",false,"receipt");
  try {
    if (!/\.(md|markdown)$/i.test(selected.name) || selected.size > 8 * 1024 * 1024 || !selected.size)
      throw new Error("请选择不超过 8 MiB 的正式版 Markdown。");
    const text = await selected.text();
    if (selected !== file.files[0] || dashboard.hidden || dialog.open) return;
    if (/草稿|待补充|演示|示例|样例|模拟(?:数据|行情|复盘|报告|样本|版)|虚构|合成数据|样本股|测试数据|(?:^|[^a-z])(?:demo|draft|mock|synthetic|example)(?![a-z])/i.test(text))
      throw new Error("无法发布样例或草稿。请选择当日收盘后的正式报告。");
    if (!text.startsWith("# A 股收盘笔记｜" + today + "　星期") || !text.includes("market-report v0.2.5"))
      throw new Error("请核对日期和版本。需要 " + today + " 的 market-report v0.2.5 正式版。");
    pendingReport = text;
    byId("confirm-message").textContent = today + " · " + selected.name;
    dialog.showModal();
  } catch (error) { status(error.message,true,"receipt"); }
});
byId("cancel").onclick = () => dialog.close();
dialog.onclose = () => { pendingReport = ""; };
byId("publish").onclick = () => {
  if (!pendingReport || busy) return;
  const report = pendingReport;
  clearFile();
  run(async () => {
    const data = await post("publish",{report});
    renderReport({d:today, mode:"official", content:data.content});
    status();
    status("今日正式版摘要已发布。",false,"receipt");
  }, "publish");
};
window.addEventListener("pagehide", lock);
window.addEventListener("pageshow", event => { if(event.persisted) run(load, "initial"); });
run(load,"initial");
