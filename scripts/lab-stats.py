"""Private local dashboard. Fetch only three aggregate result sets."""

import argparse
import json
import os
import re
import subprocess
from datetime import date, datetime, timedelta, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FIELDS = {
    "daily": "day events browsers views queries signups_out recap",
    "sources": "channel browsers views signup_out queries",
    "usage": "action feature actions browsers",
}


def iso(value):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return date.fromisoformat(value)
    raise ValueError


def period(start, end, today=None):
    today = today or datetime.now(timezone(timedelta(hours=8))).date()
    last = iso(end) if end else today
    first = iso(start) if start else last - timedelta(days=6)
    if first > last:
        raise ValueError
    return first.isoformat(), last.isoformat()


def sql(start, end):
    start, end = period(start, end)
    where = f"FROM events WHERE day BETWEEN '{start}' AND '{end}'"
    totals = """COUNT(DISTINCT visitor) browsers,
        COUNT(CASE WHEN action='view' AND feature='lab' THEN 1 END) views,
        COUNT(CASE WHEN action='signup' THEN 1 END) signup_out,
        COUNT(CASE WHEN action='query' THEN 1 END) queries"""
    return f"""
    SELECT day, COUNT(*) events, COUNT(DISTINCT visitor) browsers,
      COUNT(CASE WHEN action='view' AND feature='lab' THEN 1 END) views,
      COUNT(CASE WHEN action='query' THEN 1 END) queries,
      COUNT(CASE WHEN action='signup' THEN 1 END) signups_out,
      COUNT(CASE WHEN feature='market-report' THEN 1 END) recap
      {where} GROUP BY day ORDER BY day;
    SELECT 'all' channel, {totals} {where}
      UNION ALL SELECT COALESCE(NULLIF(source,''),'unknown') channel, {totals}
      {where} GROUP BY COALESCE(NULLIF(source,''),'unknown');
    SELECT action, feature, COUNT(*) actions, COUNT(DISTINCT visitor) browsers
      {where} AND action NOT IN ('show','view') GROUP BY action, feature ORDER BY actions DESC;
    """


def fetch(database, start, end):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}", database):
        raise ValueError
    cli = ROOT / "node_modules/wrangler/wrangler-dist/cli.js"
    result = subprocess.run(
        ["node", "--no-warnings", str(cli), "d1", "execute", database, "--remote",
         "--json", "--command", sql(start, end)],
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        check=True, timeout=90, cwd=ROOT,
    )
    rows = json.loads(result.stdout)
    if not isinstance(rows, list) or len(rows) != 3 or any(
        not isinstance(row, dict) or row.get("success") is not True for row in rows
    ):
        raise ValueError
    return dict(start=start, end=end, **{k: row["results"] for k, row in zip(FIELDS, rows)})


def normalize(raw, start=None, end=None):
    if not isinstance(raw, dict) or set(raw) - {"start", "end", *FIELDS}:
        raise ValueError
    first, last = period(start or raw.get("start"), end or raw.get("end"))
    if raw.get("start", first) != first or raw.get("end", last) != last:
        raise ValueError
    if not (raw.get("start") or start) or not (raw.get("end") or end):
        raise ValueError
    data = {"start": first, "end": last}
    for name, fields in FIELDS.items():
        names = fields.split()
        observed = set()
        entries = []
        if not isinstance(raw[name], list):
            raise ValueError
        for row in raw[name]:
            if isinstance(row, dict) and set(row) == set(names):
                row = [row[key] for key in names]
            if not isinstance(row, list) or len(row) != len(names):
                raise ValueError
            n = 2 if name == "usage" else 1
            if any(not isinstance(s, str) or not re.fullmatch(r"[\w. -]{1,48}", s) for s in row[:n]):
                raise ValueError
            if any(type(v) is not int or not 0 <= v < 2**53 for v in row[n:]):
                raise ValueError
            if name == "daily" and not first <= iso(row[0]).isoformat() <= last:
                raise ValueError
            if name == "usage" and row[0] in ("show", "view"):
                continue
            if tuple(row[:n]) in observed:
                raise ValueError
            observed.add(tuple(row[:n]))
            entries.append(row)
        data[name] = entries
    data["daily"].sort()
    if not data["sources"] and not data["daily"] and not data["usage"]:
        data["sources"] = [["all", 0, 0, 0, 0]]
    if not any(row[0] == "all" for row in data["sources"]):
        raise ValueError
    return data


def main(argv=None):
    parser = argparse.ArgumentParser(description="生成量研台 D1 本地统计报告")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--database", help="本机 Wrangler 已获授权的 D1 库名")
    source.add_argument("--input", type=Path, help="已汇总的 JSON 文件")
    parser.add_argument("--start", help="起始日 YYYY-MM-DD")
    parser.add_argument("--end", help="结束日 YYYY-MM-DD")
    parser.add_argument("-o", "--output", type=Path, required=True, help="新建私人 HTML 报告")
    args = parser.parse_args(argv)
    if args.output.suffix.lower() not in {".htm", ".html"} or args.output.exists():
        parser.error("请指定尚不存在的 HTML 文件。")
    try:
        if args.input:
            raw = json.loads(args.input.read_text(encoding="utf-8-sig"))
        else:
            raw = fetch(args.database, *period(args.start, args.end))
        data = normalize(raw, args.start, args.end)
    except (subprocess.SubprocessError, OSError):
        parser.error("读取失败，请核对文件或本机 Node、Wrangler 登录和 D1 读取权限。")
    except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
        parser.error("日期或汇总格式有误，请核对区间、列名、计数及 all 合计。")
    payload = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    try:
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            file.write(PAGE.replace("__DATA__", payload))
    except OSError:
        parser.error("无法新建文件，请检查目录和写入权限。")
    print("已生成本地统计看板。请用浏览器打开指定的 HTML 文件。")


PAGE = r"""<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>量研台 · 访问与使用</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#0b0f19;color:#e9f3ff;font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{width:min(1160px,93%);margin:24px auto}
header,nav{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
header{padding-bottom:18px;border-bottom:1px solid #26354a}
strong{font-size:18px}small{color:#6ee7cd;font-size:13px}
h1,h2,p,dl,dd{margin:0}h1{font-size:30px;margin-top:20px}
p,dt,footer{color:#b5c4db}
section,dl{border-radius:15px;background:#101827;border:1px solid #273852;overflow:hidden;margin:20px 0}
dl{display:grid;grid-template-columns:repeat(5,1fr);background:linear-gradient(112deg,#16315a,#101a2c)}
dl div{padding:22px}dd{font-size:clamp(22px,3vw,34px);font-weight:600;overflow-wrap:anywhere}dl div:first-child{color:#6ee7cd}
nav{padding:20px}h2{font-size:18px}
button{background:#17263b;color:#c2d3ec;font:inherit;border:none;padding:8px 15px;border-radius:8px;cursor:pointer}
button[aria-selected=true]{background:#245de5;color:white}button:hover{filter:brightness(1.2)}
:focus-visible{outline:3px solid #f8c76c;outline-offset:3px}
#panel{overflow:auto;max-height:61vh}
table{width:100%;border-spacing:0;white-space:nowrap;text-align:right}
td,th{padding:13px 20px;border-top:1px solid #26354a;background:#101827}
th{font-weight:500}th:first-child{text-align:left;position:sticky;left:0;z-index:1}
thead th{background:#1a283f;color:#c6d5ec;position:sticky;top:0;z-index:2}thead th:first-child{z-index:3}
tbody tr:hover>*{background:#192941}
progress{appearance:none;width:72px;height:6px;border-radius:4px;border:none;overflow:hidden;background:#26354c;vertical-align:middle;margin-right:12px}
progress::-webkit-progress-bar{background:#26354c}progress::-webkit-progress-value{background:#7bbaff}progress::-moz-progress-bar{background:#7bbaff}
section p{padding:16px 20px;border-top:1px solid #26354a}footer,section p{font-size:13px}
@media(max-width:800px){dl{grid-template-columns:repeat(2,minmax(0,1fr))}dl div{padding:14px}td,th{padding:10px 14px}nav{padding:15px}button{min-height:44px}progress{width:42px}}
</style></head>
<body><main><header><strong>QuantDash　量研台</strong><small>本地统计报告</small></header>
<h1>访问与使用</h1><p id="range"></p><dl id="summary"></dl>
<section><nav><h2>使用明细</h2><div role="tablist" aria-label="分组方式">
<button role="tab" id="daily" aria-selected="true" aria-controls="panel">每日</button>
<button role="tab" id="sources" aria-selected="false" aria-controls="panel" tabindex="-1">渠道</button>
<button role="tab" id="usage" aria-selected="false" aria-controls="panel" tabindex="-1">功能</button></div></nav>
<div id="panel" role="tabpanel" tabindex="0"></div><p id="note"></p></section>
<footer>按匿名浏览器标识统计，同一个人可能使用多个浏览器，多人也可能共享浏览器。区间内独立浏览器按全期去重，不能累加每日或各渠道的数字。注册外跳仅记录点击，无法确认注册或付款。</footer>
</main>
<script id="data" type="application/json">__DATA__</script>
<script>
const el=id=>document.getElementById(id), data=JSON.parse(el("data").textContent);
const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
const fmt=n=>n.toLocaleString("zh-CN");
const [,browsers,views,signup,queries]=data.sources.find(r=>r[0]==="all");
const recap=data.daily.reduce((n,r)=>n+r[6],0);
el("range").textContent=data.start+" 至 "+data.end+"　·　北京时间，含首尾日期";
for(const [title,value] of [["区间独立浏览器",browsers],["量研台浏览",views],["查询",queries],["注册外跳",signup],["复盘相关事件",recap]]){
 const item=make("div");item.append(make("dt",title),make("dd",fmt(value)));el("summary").append(item);
}
const headings=[["日期","全部事件","独立浏览器","量研台浏览","查询","注册外跳","复盘事件"],
 ["渠道","独立浏览器","量研台浏览","注册外跳","查询"],["动作","功能","事件次数","独立浏览器"]];
const notes=["只列有记录的日期。复盘事件包含每日复盘的全部动作。蓝条按当天事件次数比较。",
 "按渠道内去重的浏览器数排序。同一浏览器可能从不同渠道进入。蓝条按浏览器数比较。",
 "不含展示和浏览动作。蓝条按事件次数比较。注册入口点击和注册外跳可能来自同一次操作，顶部只统计 signup。"];
const labels=new Map(Object.entries({direct:"直接访问",unknown:"未知",github:"GitHub",csdn:"CSDN",zhihu:"知乎",tencent:"腾讯云",blog:"研究博客",juejin:"掘金",
 demo:"体验示例",click:"点击",klines:"K 线",register:"注册入口",average:"双均线",drawdown:"回撤分析",export:"表格导出",returns:"收益分布",strategy:"策略练习",volume:"成交量观察",
 open:"打开",read:"阅读到篇末",signup:"注册外跳",download:"下载",schedule:"生成推送配置",install:"安装入口",load:"载入",run:"运行",query:"查询",lab:"量研台","market-report":"每日复盘",ai:"AI 工具",api:"API 调试"}));
const tabs=[...document.querySelectorAll("[role=tab]")];
function display(i){
 tabs.forEach((tab,j)=>{tab.tabIndex=i===j?0:-1;tab.setAttribute("aria-selected",String(i===j))});
 const panel=el("panel"), key=tabs[i].id, metric=i===2?2:1;
 panel.setAttribute("aria-labelledby",key); el("note").textContent=notes[i];
 const rows=data[key].filter(r=>i!==1||r[0]!=="all");
 if(!rows.length){panel.replaceChildren(make("p","所选区间没有此类记录。"));return}
 rows.sort((a,b)=>i===0?b[0].localeCompare(a[0]):b[metric]-a[metric]);
 const peak=rows.reduce((n,r)=>Math.max(n,r[metric]),0);
 const table=make("table"),head=table.createTHead().insertRow(),body=table.createTBody();
 headings[i].forEach(h=>head.append(make("th",h)));
 for(const row of rows){
   const tr=body.insertRow();
   row.forEach((value,k)=>{
     const cell=make(k?"td":"th");
     if(k===metric&&peak){const bar=make("progress");bar.max=peak;bar.value=value;bar.setAttribute("aria-hidden","true");cell.append(bar)}
     cell.append(typeof value==="number"?fmt(value):labels.get(value)||value);tr.append(cell);
   });
 }
 panel.replaceChildren(table);panel.scrollTop=panel.scrollLeft=0;
}
tabs.forEach((tab,i)=>{
 tab.onclick=()=>display(i);
 tab.onkeydown=e=>{const j={ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2}[e.key];if(j!==undefined){e.preventDefault();tabs[j].focus()}};
});
display(0);
</script></body></html>"""


if __name__ == "__main__":
    main()
