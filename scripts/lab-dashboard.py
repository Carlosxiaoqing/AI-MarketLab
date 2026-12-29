"""Build a local-only MarketLab report from a stream of Cloudflare JSON lines."""

import argparse
import json
import math
import os
import sys
import tempfile
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from queue import Empty, Queue
from threading import Thread


BEIJING = timezone(timedelta(hours=8))
UNKNOWN = "日期未知"
MAX_LINE = 2 * 1024 * 1024
STEPS = {
    "open": "打开", "load": "载入", "run": "运行成功", "query": "查询成功",
    "signup": "注册外跳", "read": "阅读到篇末", "download": "点击下载",
    "install": "安装入口点击", "schedule": "旧版未分类配置", "confirm": "网页确认",
    "command": "生成本地命令", "replace": "更换接收方", "verified": "验证通过",
    "denied": "权限不足", "success": "运行或行情成功",
}
TEMPLATES = {
    "average": "双均线", "returns": "收益分布", "drawdown": "回撤分析",
    "volume": "成交量观察", "strategy": "策略练习", "export": "导出表格",
    "api": "API 调试", "migration": "AKShare 迁移", "indicators": "技术指标",
    "cases": "策略案例", "screener": "自选股筛选", "download": "数据导出",
    "home": "量研台主站", "access": "权限与用量", "ai": "AI 工具", "review": "每日复盘",
}
ALLOWED = {k: ("open", "load", "run", "query", "signup") for k in TEMPLATES}
ALLOWED["home"] = ("open", "signup")
ALLOWED["ai"] = ("open", "signup", "install")
ALLOWED["review"] = ("open", "read", "download", "signup", "install", "schedule", "confirm", "replace", "command")
TEMPLATES.update({"guide":"新手引导", "key":"行情 Key 设置", "market":"行情数据", "python":"Python 工作台",
                  "practice":"策略练习", "tools":"小工具", "unusual":"异动空间", "finder":"站内搜索", "backtest":"策略回测"})
ALLOWED.update({"guide":("signup",), "key":("signup","verified"), "market":("open","success"), "python":("open","success")})
for name in ("practice","tools","unusual","finder","backtest"):
    ALLOWED[name] = ("open",)
for name in ("api","migration","indicators","cases","screener","download","access"):
    ALLOWED[name] += ("denied",)
SOURCES = {
    "csdn": "CSDN", "zhihu": "知乎", "tencent": "腾讯云", "juejin": "掘金",
    "blog": "研究博客", "github": "GitHub", "direct": "直接或未识别",
}
GROUPS = {
    "market": "行情与其他 API", "sdk": "Python 行情代理", "health": "健康检查",
    "diagnostics": "运行诊断", "blocked-api": "受限接口", "events": "操作事件上报",
    "upstream-sdk": "QuantDash 上游", "upstream-public": "公开数据上游",
}


def day_of(record):
    """Never use the host timezone, file mtime or processing day."""
    for name in ("timestamp", "eventTimestamp", "Timestamp"):
        value = record.get(name)
        try:
            if isinstance(value, str) and value.isascii() and value.isdecimal():
                value = int(value)
            if type(value) in (int, float) and math.isfinite(value):
                seconds = value / 1000 if value >= 10**11 else value
                moment = datetime.fromtimestamp(seconds, BEIJING)
            elif isinstance(value, str) and len(value) <= 40:
                raw = value[:-1] + "+00:00" if value.endswith("Z") else value
                moment = datetime.fromisoformat(raw)
                if moment.tzinfo is None:
                    continue
                moment = moment.astimezone(BEIJING)
            else:
                continue
            return moment.date().isoformat()
        except (ValueError, OverflowError, OSError):
            continue
    return None


def decode(value):
    try:
        data = json.loads(value) if isinstance(value, (bytes, str)) else value
    except (ValueError, RecursionError):
        return {}
    return data if isinstance(data, dict) else {}


def events(record):
    """Read one format per line, and only the structured first console argument."""
    fallback = day_of(record)
    logs = record.get("logs")
    if isinstance(logs, list):
        entries = logs
    elif "lab" in record or record.get("event") == "request_summary":
        yield fallback or UNKNOWN, record
        return
    else:
        entries = [record]
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        message = entry.get("message")
        if isinstance(message, list):
            message = message[0] if message else None
        event = decode(message)
        if event:
            yield day_of(entry) or fallback or day_of(event) or UNKNOWN, event


def records(stream):
    """Read JSONL and Wrangler's indented JSON with unindented outer braces."""
    pending = None
    while True:
        line = stream.readline(MAX_LINE + 1)
        if not line:
            break
        if len(line) > MAX_LINE:
            pending = None
            while line and not line.endswith(b"\n"):
                line = stream.readline(MAX_LINE + 1)
            continue
        if line.rstrip() == b"{":
            pending = bytearray(line)
        elif pending is None:
            yield decode(line)
        elif len(pending) + len(line) > MAX_LINE:
            pending = None
        elif line.rstrip() == b"}":
            yield decode(bytes(pending) + line)
            pending = None
        else:
            pending.extend(line)


def increments(stream):
    # Only dates, known labels, and counts cross the input/output boundary.
    for record in records(stream):
        for day, event in events(record):
            label = event.get("lab")
            if isinstance(label, str) and len(label) <= 96:
                parts = label.split(".")
                if len(parts) == 3:
                    step, template, source = parts
                    if step in ALLOWED.get(template, ()) and source in SOURCES:
                        yield "usage", (day, template, source), {step: 1}
            elif event.get("event") == "request_summary":
                group = event.get("group")
                if not isinstance(group, str) or group not in GROUPS:
                    continue
                counts = [event.get(field) for field in ("total", "errors", "throttled")]
                if not all(type(n) is int and 0 <= n <= 2**31 - 1 for n in counts):
                    continue
                total, errors, throttled = counts
                if total and throttled <= errors <= total:
                    yield "requests", (day, group), dict(total=total, errors=errors, throttled=throttled)


class Totals:
    def __init__(self):
        self.tables = {"usage": defaultdict(Counter), "requests": defaultdict(Counter)}

    def add(self, table, key, counts):
        self.tables[table][key].update(counts)

    def snapshot(self):
        return {
            name: [[*key, *[c[s] for s in cols]] for key, c in sorted(self.tables[name].items())]
            for name, cols in (("usage", STEPS), ("requests", ("total", "errors", "throttled")))
        }


def aggregate(stream):
    totals = Totals()
    for item in increments(stream):
        totals.add(*item)
    return totals.snapshot()


def identity(path):
    stat = path.lstat()
    return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns


def save(path, data, interval=0, previous=None):
    data.update(steps=list(STEPS.values()), templates=TEMPLATES, sources=SOURCES,
                groups=GROUPS, interval=interval,
                allowed={k: [step in actions for step in STEPS] for k, actions in ALLOWED.items()})
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    page = PAGE.replace("__DATA__", payload)
    if previous is None:
        with path.open("x", encoding="utf-8") as output:
            if hasattr(os, "fchmod"):
                os.fchmod(output.fileno(), 0o600)
            output.write(page)
    else:
        # Update only this session's report. Never partially rewrite an open page.
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
            staged = Path(temp.name)
        try:
            staged.write_text(page, encoding="utf-8")
            if identity(path) != previous:
                raise FileExistsError
            staged.replace(path)
        finally:
            staged.unlink(missing_ok=True)
    return identity(path)


def live(path, interval):
    if path.exists() or path.is_symlink():
        raise FileExistsError
    queue = Queue(maxsize=256)

    def listen():
        try:
            # Keep the blocking pipe off the refresh timer. Queue only safe increments.
            with os.fdopen(os.dup(sys.stdin.fileno()), "rb") as stream:
                for item in increments(stream):
                    queue.put(item)
        except OSError:
            queue.put(False)
        finally:
            queue.put(None)

    Thread(target=listen, daemon=True).start()
    totals = Totals()
    previous = None
    dirty = False
    deadline = 0
    print("等待有效记录。按 Ctrl+C 结束并保留本次汇总。", flush=True)
    try:
        while True:
            wait = max(0, deadline - time.monotonic()) if dirty else 1
            try:
                item = queue.get(timeout=wait)
                if item is None:
                    break
                if item is False:
                    raise OSError
                totals.add(*item)
                dirty = True
            except Empty:
                pass
            if dirty and time.monotonic() >= deadline:
                previous = save(path, totals.snapshot(), interval, previous)
                if not deadline:
                    print("已生成本地看板，可打开指定的 HTML 文件。", flush=True)
                deadline = time.monotonic() + interval
                dirty = False
    except KeyboardInterrupt:
        pass
    if previous or dirty:
        save(path, totals.snapshot(), previous=previous)
        return True
    return False


def main(argv=None):
    parser = argparse.ArgumentParser(description="用 Cloudflare Pages JSONL 生成本地量研台汇总报告")
    parser.add_argument("input", nargs="?", default="-", help="JSONL 文件，默认从标准输入读取")
    parser.add_argument("-o", "--output", required=True, type=Path, help="新建 .html 或 .htm 文件")
    parser.add_argument("--live", type=int, metavar="秒", help="持续汇总标准输入，每隔指定秒数刷新")
    args = parser.parse_args(argv)
    if args.output.suffix.lower() not in {".html", ".htm"}:
        parser.error("请指定 .html 或 .htm 输出文件。")
    if args.live is not None and (args.input != "-" or not 1 <= args.live <= 3600):
        parser.error("--live 只支持标准输入，刷新间隔为 1 至 3600 秒。")
    try:
        if args.live:
            valid = live(args.output, args.live)
        else:
            if args.input == "-":
                data = aggregate(sys.stdin.buffer)
            else:
                with open(args.input, "rb") as stream:
                    data = aggregate(stream)
            valid = data["usage"] or data["requests"]
            if valid:
                save(args.output, data)
    except FileExistsError:
        parser.error("输出文件已存在或已被其他进程修改，请指定新文件名。")
    except OSError:
        parser.error("无法读取日志或保存报告，请检查文件和权限。")
    if not valid:
        parser.error("未找到可用的操作事件或请求汇总，未生成报告。")
    print("已生成本地汇总报告，请用浏览器打开指定的 HTML 文件。")


PAGE = r"""<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>量研台使用概览 · QuantDash</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--line:#283751;--soft:#acbdd5;--blue:#8cc3ff;--green:#69dfcc}
body{margin:0;background:#0b0f19;color:#eef5ff;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main,header>div{max-width:1264px;margin:auto;padding:0 32px}
header{border-bottom:1px solid var(--line);background:#101827}
header>div,.row,.tools,.brand,[role=tablist]{display:flex;align-items:center;gap:12px}
header>div,.row{justify-content:space-between;flex-wrap:wrap}
header>div{min-height:62px}
.brand{font-size:17px;font-weight:650}
.brand span{font-weight:400;color:var(--soft);border-left:1px solid #42506a;padding-left:12px;font-size:14px}
.private{font-size:13px;color:var(--green)}
h1,h2,p{margin:0}
h1{font-size:clamp(26px,4vw,34px);letter-spacing:-.04em}
h2{font-size:18px}
p,small,label,footer{color:var(--soft)}
small,label,footer{font-size:13px}
.intro{margin:26px 0 20px}
.tools{align-items:end;flex-wrap:wrap}
select,button{border:1px solid #344661;border-radius:8px;padding:8px 12px;background:#142136;color:inherit;min-height:42px;cursor:pointer;font:inherit}
select{display:block;min-width:135px;color:#f2f6ff;font-size:14px;margin-top:4px}
button:hover,select:hover{background:#203455}
button:focus-visible,select:focus-visible,[tabindex]:focus-visible{outline:3px solid #f4c26a;outline-offset:3px}
.box{background:#101827;border-radius:14px;border:1px solid var(--line);margin-bottom:18px;overflow:hidden}
.metrics{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));margin:0;background:linear-gradient(115deg,#132847,#101a2c)}
.metrics div{padding:20px 24px;border-right:1px solid var(--line)}
.metrics div:last-child{border:0}
dt{color:#bbd0e8}
dd{margin:4px 0 0;font-size:clamp(24px,3vw,34px);font-weight:620;line-height:1.3;overflow-wrap:anywhere}
.more{background:#111c2e;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid var(--line)}
.more div{padding:14px 24px}
.more dd{font-size:20px;color:var(--green)}
.head{padding:18px 22px 15px}
[role=tablist]{padding:3px;gap:2px;background:#0b1423;border-radius:9px}
[role=tab]{font-size:14px;border:none;background:none;color:var(--soft);min-height:36px;padding:6px 14px}
[role=tab]:hover{color:white}
[aria-selected=true]{color:white;background:#245de5}
.scroll{overflow:auto;max-height:485px}
table{width:100%;border-spacing:0;text-align:right;white-space:nowrap}
td,th{padding:12px 14px;border-top:1px solid var(--line);background:#101827}
th{font-weight:500}
thead th{position:sticky;top:0;background:#172438;z-index:2;color:#b8c9df;font-size:13px}
tr>:first-child{text-align:left;padding-left:22px;position:sticky;left:0;z-index:1}
thead tr>:first-child{z-index:3}
tr>:last-child{padding-right:22px}
tbody tr:hover>*{background:#17263b}
.number{display:flex;align-items:center;justify-content:end;gap:10px;color:var(--blue);font-weight:600}
progress{appearance:none;border:0;border-radius:4px;overflow:hidden;width:72px;height:6px;background:#26354c}
progress::-webkit-progress-bar{background:#26354c}progress::-webkit-progress-value{background:#77b4ff}
progress::-moz-progress-bar{background:#77b4ff}
.warn{color:#ffc684}
.foot,.empty{padding:13px 22px;font-size:13px;color:var(--soft);border-top:1px solid var(--line)}
.empty{font-size:15px;text-align:center;padding:35px}
footer{padding:2px 0 32px}
@media(max-width:860px){
main,header>div{padding:0 16px}.intro{margin:18px 0}
.tools{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:10px}
label{min-width:0}select{font-size:16px;min-width:0;width:100%}
.metrics{grid-template-columns:repeat(3,1fr)}.metrics div{padding:14px}
.more{grid-template-columns:repeat(2,1fr)}.metrics div:nth-child(3){border-right:0}
.head,.foot{padding:14px}tr>:first-child{padding-left:14px}td,th{padding:10px}
}
@media(max-width:470px){.metrics{grid-template-columns:repeat(2,1fr)}.metrics div:nth-child(odd){border-right:1px solid var(--line)}.metrics div:nth-child(even){border:0}.metrics:not(.more) div:last-child{grid-column:span 2;border:0}.brand{gap:8px}.private{font-size:12px}}
</style></head>
<body><header><div><div class="brand">
<svg width="27" height="27" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#2966de"/><path d="M6 20v-5m5 5V9m5 11v-8m5 8V5" stroke="white" stroke-width="2.5"/></svg>
QuantDash <span>量研台</span></div><span class="private" id="mode">本地汇总报告</span></div></header>
<main>
<div class="row intro"><div><h1>使用概览</h1><p id="scope" role="status"></p></div>
<div class="tools" role="group" aria-label="筛选记录">
<label>日期（北京时间）<select id="day"><option value="">全部日期</option></select></label>
<label>模板或工具<select id="template"><option value="">全部模板</option></select></label>
<label>来源<select id="source"><option value="">全部来源</option></select></label>
<button id="reset">重置筛选</button></div></div>
<noscript>请允许浏览器执行此文件的内嵌脚本，以查看和筛选本地汇总。</noscript>
<section class="box" aria-label="操作次数"><dl class="metrics" id="primary"></dl><dl class="metrics more" id="extra"></dl></section>
<section class="box"><div class="row head"><h2>使用明细</h2>
<div role="tablist" aria-label="分组方式">
<button id="by-template" role="tab" aria-selected="true" aria-controls="detail">按模板</button>
<button id="by-source" role="tab" aria-selected="false" aria-controls="detail" tabindex="-1">按来源</button>
<button id="by-day" role="tab" aria-selected="false" aria-controls="detail" tabindex="-1">按日期</button>
</div></div>
<div id="detail" role="tabpanel" tabindex="0" class="scroll"></div>
<p class="foot">同一人可重复操作。「—」表示没有相应记录或该模板不采集此项。注册外跳、下载和安装只记录点击，生成配置不代表推送成功。</p>
</section>
<section class="box"><div class="row head"><div><h2>服务请求与限流</h2><p id="totals"></p></div>
<small>只按日期筛选，无法按模板或来源拆分</small></div>
<div class="scroll" id="health" tabindex="0" role="region" aria-label="服务请求明细"></div>
<p class="foot">仅汇总 Worker 报出的窗口，按上报时间归日。错误含 HTTP 429。上游请求单列，不计入入口请求。静态页面访问未统计。</p>
</section>
<footer>仅包含所导入日志中的汇总记录。采样、隐私设置和未上报的窗口可能造成缺失。无法据此统计独立访客、开户或付费人数。</footer>
</main>
<script id="data" type="application/json">__DATA__</script>
<script>
'use strict';
const byId = id => document.getElementById(id);
const data = JSON.parse(byId('data').textContent);
const fmt = n => n.toLocaleString('zh-CN');
const labels = [null, data.templates, data.sources];
const selectors = ['day','template','source'].map(byId);
const tabs = Array.from(document.querySelectorAll('[role=tab]'));
let dimension = 1;
function node(tag, text, style) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (style) el.className = style;
  return el;
}
function appendOptions(el, keys, names) {
  keys.forEach(key => el.add(new Option(names ? names[key] : key, key)));
}
const days = [...new Set([...data.usage,...data.requests].map(row => row[0]))].sort().reverse();
appendOptions(selectors[0], days, null);
appendOptions(selectors[1], [...new Set(data.usage.map(row => row[1]))], data.templates);
appendOptions(selectors[2], [...new Set(data.usage.map(row => row[2]))], data.sources);
const figures = data.steps.map((title, i) => {
  const div = node('div'), value = node('dd');
  div.append(node('dt',title),value);
  byId(i < 5 ? 'primary' : 'extra').append(div);
  return value;
});
function sum(rows, offset, length) {
  const result = Array(length).fill(0);
  for (const row of rows) result.forEach((_, i) => result[i] += row[i + offset]);
  return result;
}
function actions(rows) {
  return sum(rows,3,figures.length).map((count,i) =>
    rows.some(row => data.allowed[row[1]][i]) ? count : null);
}
function showTable(container, title, headings, rows, empty, meter) {
  if (!rows.length) {
    container.replaceChildren(node('p',empty,'empty'));
    return;
  }
  const table = node('table');
  table.setAttribute('aria-label',title);
  const head = table.createTHead().insertRow(), body = table.createTBody();
  for (const name of headings) {
    const cell = node('th',name);
    cell.scope = 'col';
    head.append(cell);
  }
  const peak = rows.reduce((n, row) => Math.max(n, row[1]), 0);
  for (const [label, ...values] of rows) {
    const tr = body.insertRow(), first = node('th',label);
    first.scope = 'row';
    tr.append(first);
    values.forEach((value,i) => {
      const td = tr.insertCell();
      if (meter && !i && peak) {
        const box = node('div',undefined,'number'), bar = node('progress');
        bar.max = peak;
        bar.value = value;
        bar.setAttribute('aria-hidden','true');
        box.append(bar,fmt(value));
        td.append(box);
      } else {
        td.textContent = value === null ? '—' : fmt(value);
        if (!meter && i === 2 && value) td.className = 'warn';
      }
    });
  }
  container.replaceChildren(table);
}
function update() {
  const [day, template, source] = selectors.map(s => s.value);
  const usage = data.usage.filter(r => (!day || r[0] === day) && (!template || r[1] === template) && (!source || r[2] === source));
  const counts = actions(usage);
  figures.forEach((el,i) => el.textContent = counts[i] === null ? '—' : fmt(counts[i]));
  byId('scope').textContent = usage.length ? '共 ' + fmt(counts.reduce((a,b)=>a+b)) + ' 次操作，含重复使用' : '当前范围没有操作记录';
  const groups = new Map();
  for (const row of usage) {
    const key = row[dimension];
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  const rows = [...groups].map(([k,v]) => [dimension ? labels[dimension][k] : k,...actions(v)]);
  rows.sort((a,b) => dimension ? b[1]-a[1] : b[0].localeCompare(a[0]));
  const detail = byId('detail');
  detail.setAttribute('aria-labelledby',tabs[(dimension+2)%3].id);
  showTable(detail,'操作次数',[['日期','模板或工具','来源'][dimension],...data.steps],rows,
            data.usage.length ? '这组筛选没有记录，请调整条件或重置筛选。' : '日志中没有可用的操作记录。',true);
  const requests = data.requests.filter(r => !day || r[0] === day);
  const totals = sum(requests.filter(r => !r[1].startsWith('upstream-')),2,3);
  byId('totals').textContent = totals[0] ? '入口请求 ' + fmt(totals[0]) + ' 次，触发限流 ' + fmt(totals[2]) + ' 次' : '未收到入口请求汇总';
  const health = [];
  for (const [key,name] of Object.entries(data.groups)) {
    const subset = requests.filter(r => r[1] === key);
    if (subset.length) health.push([name,...sum(subset,2,3)]);
  }
  showTable(byId('health'),'服务请求',['操作组','请求','错误','其中 429'],health,'该日期没有请求汇总记录。',false);
}
selectors.forEach(el => el.addEventListener('change',update));
byId('reset').onclick = () => { selectors.forEach(el => el.selectedIndex = 0); update(); };
tabs.forEach((tab,i) => {
  tab.onclick = () => {
    dimension = [1,2,0][i];
    tabs.forEach((el,j) => {
      el.tabIndex = i === j ? 0 : -1;
      el.setAttribute('aria-selected',String(i === j));
    });
    update();
  };
  tab.onkeydown = event => {
    const index = {ArrowRight:(i+1)%3,ArrowLeft:(i+2)%3,Home:0,End:2}[event.key];
    if (index !== undefined) { event.preventDefault(); tabs[index].focus(); }
  };
});
if (location.protocol === 'file:' && data.interval) {
  byId('mode').textContent = '本地报告 · 每 ' + data.interval + ' 秒刷新';
  // Keep only the selected aggregate filters across reloads. Never send a request.
  setTimeout(() => {
    try {
      history.replaceState({values: selectors.map(s=>s.value), dimension},'');
    } catch {}
    location.reload();
  }, data.interval * 1000);
}
if (Array.isArray(history.state?.values)) {
  selectors.forEach((select, i) => {
    const value = history.state.values[i];
    if (Array.from(select.options).some(option => option.value === value)) select.value = value;
  });
  if ([0,1,2].includes(history.state.dimension)) tabs[(history.state.dimension+2)%3].click();
}
update();
</script></body></html>"""


if __name__ == "__main__":
    main()
