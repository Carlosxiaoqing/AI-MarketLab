import { PriceBars, displayTime } from "./PriceBars";
import { sample } from "./Launchpad";
import { AssistantHub } from "./AssistantHub";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Copy,
  X,
  Play,
  Share2,
  CandlestickChart,
} from "lucide-react";
import {
  QuantDashMarketClient,
  MarketApiError,
} from "../services/authenticatedMarketService";
import { signupUrl, trackLab } from "../services/labEvents";

const templates = (days:number) => [
  [
    "average",
    "双均线",
    `比较 5 日与 ${days} 日趋势`,
    `df["MA5"] = df.close.rolling(5).mean()\ndf["MA${days}"] = df.close.rolling(${days}).mean()`,
  ],
  [
    "drawdown",
    "回撤分析",
    "定位窗口内的历史高点",
    'df["peak"] = df.close.cummax()\ndf["drawdown_pct"] = (df.close/df.peak-1)*100',
  ],
  [
    "volume",
    "成交量观察",
    "对照此前五日平均成交量",
    'df["ratio"] = df.volume / df.volume.shift().rolling(5).mean()',
  ],
  [
    "returns",
    "收益分布",
    "比较逐日变化与波动",
    'df["change_pct"] = df.close.pct_change()*100\nprint(df.change_pct.describe())',
  ],
  [
    "strategy",
    "策略练习",
    "观察前一日信号的表现",
    'signal = df.close > df.close.rolling(5).mean()\ndf["demo_nav"] = (1+df.close.pct_change().fillna(0)*signal.shift(1,fill_value=False)).cumprod()',
  ],
  [
    "export",
    "导出表格",
    "生成一份模拟行情工作簿",
    'df.to_excel("demo.xlsx",index=False)',
  ],
];
const preview = {
  timestamp: sample.map(b => Date.UTC(2025, 0, b.day)),
  open: sample.map(b=>b.open), high: sample.map(b=>b.high),
  low: sample.map(b=>b.low), close: sample.map(b=>b.close),
  volume: sample.map(b=>b.volume),
};
const snapshot = [{symbol:"DEMO", timestamp:preview.timestamp[29],
  last_price:sample[29].close,prev_close:sample[28].close,volume:sample[29].volume}];
const labels: Record<string,string> = {timestamp:"时间戳",symbol:"代码",open:"开盘",high:"最高",low:"最低",close:"收盘",volume:"成交量",prev_close:"昨收",last_price:"最新价"};
const base =
  'import pandas as pd\nprint("DEMO · 30 根合成日线")\ndf = pd.DataFrame(' +
  JSON.stringify(sample) +
  ")\n";
const field =
  "rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm w-full mt-1 text-white";
const action =
  "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 font-medium text-sm bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50";
const secondary =
  "inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white rounded-lg px-3 py-2 bg-slate-800";
export function Studio({
  initial, suspended,
  apiKey,
  close,
  openKey,
  load,
}: {
  initial: string; suspended: boolean;
  apiKey: string;
  close: () => void;
  openKey: () => void;
  load: (code: string, template: string) => void;
}) {
  const days = initial==="average10" || initial==="real:average10" ? 10 : 20;
  const examples = templates(days);
  const dialog = useRef<HTMLDialogElement>(null);
  const [demo, setDemo] = useState(!apiKey.trim() && !initial.startsWith("real:"));
  const [analysis, setAnalysis] = useState(initial.startsWith("real:") ? initial.slice(5).replace(/^average10$/,"average") : "");
  const [id, choose] = useState(analysis ? "api" :
    initial === "api" || initial === "ai" || examples.some(x=>x[0]===initial) ? initial : "average");
  const content = useRef<HTMLDivElement>(null);
  useEffect(()=>{content.current?.scrollTo(0,0)},[id]);
  useEffect(()=>{
    const el=dialog.current;
    if (!suspended) el?.showModal();
    return ()=>el?.close();
  },[suspended]);
  const [symbol, setSymbol] = useState("600519.SH"),
    [period, setPeriod] = useState("1d"),
    [count, setCount] = useState(30),
    [adjust, setAdjust] = useState("none");
  const [mode, setMode] = useState("klines"),
    [view, setView] = useState("表格");
  const [result, show] = useState<{ data: any; ms: number } | null>(null);
  const [denied, setDenied] = useState(false);
  const [msg, say] = useState(""),
    [busy, setBusy] = useState(false);
  const request = useRef<QuantDashMarketClient | null>(null);
  useEffect(() => {
    if(id!=="ai") trackLab("open", id);
    return () => request.current?.dispose();
  }, []);
  useEffect(() => {
    request.current?.dispose();
    request.current = null;
    show(null);
    setDenied(false);
    say("");
    setBusy(false);
  }, [id, mode, symbol, period, count, adjust, apiKey, demo]);
  const ai = id === "ai";
  const api = id === "api",
    item = examples.find((x) => x[0] === id) || examples[0];
  const quote = mode === "quotes";
  const valid =
    /^[A-Z0-9.-]{1,14}\.(SH|SZ|BJ|HK|US)$/.test(symbol) &&
    (quote || (Number.isInteger(count) &&
    count > 0 &&
    count <= 100));
  const params: Record<string, string> = quote
    ? { symbols: symbol }
    : { symbol, period, count: String(count), adjust };
  const endpoint =
    "https://api.quantdash.net/v1/" + mode + "?" + new URLSearchParams(params);
  const call = quote
    ? "quotes.get(symbols=[" + JSON.stringify(symbol) + "], to_dataframe=True)"
    : "klines.get(" +
      JSON.stringify(symbol) +
      ', period="' +
      period +
      '", count=' +
      count +
      ', adjust="' +
      adjust +
      '", to_dataframe=True)';
  const py =
    "from quantdash import QuantDash\nwith QuantDash() as qd:\n    df = qd." +
    call +
    "\n    print(df.tail())";
  const snippet: Record<string, string> = {
    Python: py,
    curl: 'curl -H "X-API-Key: $QUANTDASH_API_KEY" "' + endpoint + '"',
    JavaScript:
      'const r = await fetch("' +
      endpoint +
      '", {headers: {"X-API-Key": process.env.QUANTDASH_API_KEY}})\nconsole.log(await r.json())',
  };
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      say("已复制");
    } catch {
      say("剪贴板不可用，请手动复制");
    }
  }
  async function query() {
    if (demo || !valid || busy) return;
    if (!apiKey.trim()) {
      openKey();
      return;
    }
    const c = new QuantDashMarketClient(apiKey);
    request.current = c;
    setBusy(true);
    setDenied(false);
    say("");
    show(null);
    try {
      const start = performance.now(),
        data = await c.playground(mode, params);
      if (request.current !== c) return;
      if (
        !data ||
        (quote ? !Array.isArray(data) : !Array.isArray(data.timestamp))
      )
        throw new MarketApiError(422);
      show({ data, ms: Math.round(performance.now() - start) });
      setView("表格");
      trackLab("query", "api");
    } catch (e) {
      if (request.current === c) {
        setDenied(e instanceof MarketApiError && e.status === 403);
        say(e instanceof MarketApiError ? e.message : "查询失败，请检查网络");
      }
    } finally {
      c.dispose();
      if (request.current === c) setBusy(false);
    }
  }
  const unbound = !apiKey.trim();
  const data = demo ? (quote ? snapshot : preview) : result?.data;
  const selected = examples.find(x=>x[0]===analysis) || examples[0];
  const market = ({SH:"沪市",SZ:"深市",BJ:"北交所",HK:"港股",US:"美股"} as Record<string,string>)[symbol.split(".").pop()!] || "未识别市场";
  const access = quote ? "行情快照" : (period.endsWith("m") ? "分钟 K 线" : "日 / 周 / 月 K 线");
  function switchToReal(){
    setDemo(false);
    setAnalysis(id);
    setMode("klines");setPeriod("1d");setView("表格");setCount(30);
    choose("api");
  }
  const rows: any[] = !data
    ? []
    : quote
      ? data
      : data.timestamp.map((t: number, i: number) =>
          Object.fromEntries(
            Object.keys(data)
              .filter((k) => Array.isArray(data[k]))
              .map((k) => [k, data[k][i]]),
          ),
        );
  const columns = quote
    ? ["symbol", "timestamp", "last_price", "prev_close", "volume"]
    : ["timestamp", "open", "high", "low", "close", "volume"];
  const signup = signupUrl(id);
  const shareId = id==="average" && days===10 ? "average10" : id;
  const realCode = () => {
    const records = rows.map(r => Object.fromEntries(columns.map(col=>[col,typeof r[col]==="number" && Number.isFinite(r[col]) ? r[col] : null])));
    return 'import json, pandas as pd\nprint("真实行情 · '+symbol+' · '+period+' · '+adjust+'")\ndf = pd.DataFrame(json.loads('+JSON.stringify(JSON.stringify(records))+')).sort_values("timestamp").reset_index(drop=True)\ndf.insert(0, "北京时间", pd.to_datetime(df.timestamp, unit="ms", utc=True).dt.tz_convert("Asia/Shanghai").dt.strftime("%Y-%m-%d %H:%M:%S"))\n'+selected[3].replace('demo.xlsx','market.xlsx')+'\nprint(df.tail(10))';
  };
  function loadDemo(){
    trackLab("load", id);
    load(base + item[3] + "\nprint(df.tail(10))",shareId);
  }
  return (
    <dialog
      ref={dialog}
      aria-label="模板中心"
      onCancel={close}
      className="lab-studio m-auto open:flex flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0e1627] text-slate-100 shadow-2xl backdrop:bg-black/70"
    >
      <div className="lab-top shrink-0 flex items-center px-3 sm:px-5 border-b border-slate-800 bg-[#0e1627] gap-2">
        <button
          className={api || ai ? secondary : action}
          onClick={() => choose("average")}
        >
          场景模板
        </button>
        <button
          className={api ? action : secondary}
          onClick={() => choose("api")}
        >
          API 调试
        </button>
        <button className={ai?action:secondary} onClick={()=>choose("ai")}>AI 工具</button>
        <button
          className="ml-auto p-2"
          aria-label="关闭模板中心"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div ref={content} className="lab-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
        {ai ? <AssistantHub copy={copy}/> : !api ? (
          <div className="grid gap-5 md:grid-cols-[220px_1fr]">
            <div className="grid grid-cols-3 md:grid-cols-1 gap-2">
              {examples.map(([key, title, desc]) => (
                <button
                  key={key}
                  aria-pressed={id === key}
                  onClick={() => choose(key)}
                  className={
                    "text-center md:text-left py-3 px-1 md:px-3 rounded-xl border " +
                    (id === key
                      ? "border-blue-500 bg-blue-500/10"
                      : "border-slate-800 hover:bg-slate-800")
                  }
                >
                  <strong className="text-sm">{title}</strong>
                  <span className="hidden md:block text-xs mt-1 text-slate-400">
                    {desc}
                  </span>
                </button>
              ))}
            </div>
            <section className="min-w-0">
              <div className="flex gap-2 items-center text-teal-300 text-xs">
                <CandlestickChart size={17} />模拟数据 · 30 根日线
              </div>
              <h2 className="text-xl font-semibold mt-3">{item[1]}</h2>
              <PriceBars bars={sample.map((bar,i)=>({...bar,timestamp:preview.timestamp[i]}))} />
              <pre className="text-xs text-sky-200 bg-slate-950 p-4 rounded-xl overflow-auto leading-6">
                {item[3]}
              </pre>

            </section>
          </div>
        ) : (
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold sm:text-xl">QuantDash API</h2>
              <div className="inline-flex rounded-xl bg-slate-950/70 p-1 text-sm" role="group" aria-label="数据来源">
                {[true,false].map(sampleMode=><button key={String(sampleMode)} aria-pressed={demo===sampleMode}
                  className="rounded-lg px-2 py-2 text-xs sm:px-3 sm:text-sm text-slate-400 aria-pressed:bg-blue-600 aria-pressed:text-white"
                  onClick={()=>{setDemo(sampleMode);setView("表格")}}>
                  {sampleMode?"模拟数据":"真实查询"}
                </button>)}
              </div>
            </div>
            <fieldset
              disabled={busy}
              className="grid grid-cols-2 sm:grid-cols-5 items-end gap-3 text-xs text-slate-400 my-4"
            >
              <label>
                接口
                <select
                  className={field}
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                >
                  <option value="klines">历史 K 线</option>
                  <option value="quotes">行情快照</option>
                </select>
              </label>
              {demo && !snippet[view] ? <span className="self-end py-3 text-teal-300 sm:col-span-4">{quote?"模拟快照":"30 根模拟日线"} · 免 Key</span> : <>
              <label>
                证券代码
                <input
                  aria-label="证券代码"
                  className={field}
                  value={symbol}
                  maxLength={18}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                />
              </label>
              {!quote && (
                <>
                  <label>
                    周期
                    <select
                      className={field}
                      value={period}
                      onChange={(e) => setPeriod(e.target.value)}
                    >
                      {["1d", "1w", "1M", "1m", "5m", "15m", "30m", "60m"].map(
                        (p) => (
                          <option key={p}>{p}</option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    数量 · 1–100
                    <input
                      className={field}
                      type="number"
                      min="1"
                      max="100"
                      value={count || ""}
                      onChange={(e) => setCount(Number(e.target.value))}
                    />
                  </label>
                  <label>
                    价格口径
                    <select
                      className={field}
                      value={adjust}
                      onChange={(e) => setAdjust(e.target.value)}
                    >
                      <option value="none">不复权</option>
                      <option value="forward">前复权</option>
                      <option value="backward">后复权</option>
                    </select>
                  </label>
                </>
              )}
              </>}
            </fieldset>
            {!demo && <div className="mb-4 flex items-center justify-between gap-2 text-xs text-slate-400">
              <span>{valid ? market+" · "+access : "请检查证券代码及查询数量"}</span>
              <a className="shrink-0 text-sky-300" href="https://quantdash.net/pricing/" target="_blank" rel="noreferrer">套餐权限 ↗</a>
            </div>}
            {!demo && !quote && result && rows.length>0 && <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-300">
              <label>分析模板
                <select className="ml-2 rounded-lg bg-slate-800 px-2 py-2" value={selected[0]} onChange={e=>setAnalysis(e.target.value)}>
                  {examples.map(([key,title])=><option key={key} value={key}>{title}{key==="average" ? " 5 / "+days : ""}</option>)}
                </select>
              </label>
              <button className="lab-primary" onClick={()=>load(realCode(),"")}>载入查询结果 · {selected[1]} →</button>

              {selected[0]==="average" && (result ? rows.length : count)<days && <span>{days} 期均线至少需要 {days} 根 K 线。</span>}
            </div>}
            {denied && (
              <div role="alert" className="mb-3 rounded-lg bg-amber-950/40 p-3 text-sm text-amber-100">
                <p>当前 Key 无法查询 {symbol} 的{quote ? "行情快照" : period + " K 线"}。请核对套餐支持的市场、接口和周期。</p>

                <div className="mt-2 flex flex-wrap gap-4">
                  <button className="underline" onClick={() => choose("average")}>试用双均线模板</button>
                  <a className="underline" href="https://quantdash.net/pricing/" target="_blank" rel="noreferrer">查看套餐与权限</a>
                </div>
              </div>
            )}
            <div className="flex justify-between sm:justify-start sm:gap-1 border-b border-slate-700">
              {["表格", "JSON", "Python", "curl", "JavaScript"].map((t) => (
                <button
                  key={t}
                  className={
                    "px-1 py-2 text-xs sm:px-2 sm:text-sm " +
                    (view === t
                      ? "text-sky-300 border-b-2 border-sky-400"
                      : "text-slate-400")
                  }
                  onClick={() => setView(t)}
                >
                  {t}
                </button>
              ))}
            </div>

            {snippet[view] ? (
              <div>
                <pre className="p-4 text-xs overflow-auto bg-slate-950">
                  {snippet[view]}
                </pre>
                <button
                  className={secondary}
                  onClick={() => copy(snippet[view])}
                >
                  <Copy size={14} />
                  复制代码
                </button>
              </div>
            ) : !data ? (
              <p className="p-6 text-sm text-slate-400">
                {unbound?"绑定个人 Key 后可查询":"等待查询"}
              </p>
            ) : view === "JSON" ? (
              <pre className="p-4 text-xs overflow-auto max-h-72">
                {JSON.stringify(data, null, 2)}
              </pre>
            ) : (
              <>
                {!demo && result && <p className="mt-3 text-xs text-teal-300">真实行情 · {symbol} · {rows.length} 条 · {result.ms} ms</p>}
                {!quote && (
                  <PriceBars key={result ? "live" : "demo"} bars={rows} />
                )}
                <div className="mt-3 overflow-auto max-h-60">
                  <table className="text-xs text-right w-full tabular-nums whitespace-nowrap">
                    <thead className="sticky top-0 bg-[#111c30] z-10">
                      <tr>
                        <th className="sticky left-0 bg-[#111c30] p-2 text-left">北京时间<span className="block text-slate-400">UTC+8</span></th>
                        {columns.map((k) => (
                          <th className="p-2" key={k}>
                            <span className="block whitespace-nowrap text-slate-400">{labels[k]}{k==="timestamp"?" (ms)":""}</span>{k}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr className="border-t border-slate-800" key={i}>
                          <td className="sticky left-0 bg-[#111c30] p-2 text-left">{displayTime(r.timestamp).split(" ").map((part,j)=><span key={j} className="max-sm:block">{j===1 ? " " : ""}{part}</span>)}</td>
                          {columns.map((k) => (
                            <td key={k} className="p-2">
                              {String(r[k] ?? "—")}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
          <button className={secondary} onClick={()=>copy("https://quantdash-marketlab.pages.dev/?template="+shareId)}>
            <Share2 size={15}/>{ai?"分享工具页":"分享模板"}
          </button>
          {api && !unbound && !demo && <button className={secondary} onClick={openKey}>管理 Key</button>}
        </div>
      </div>
      <footer className="lab-actions shrink-0 border-t border-slate-800 bg-[#101b30] px-3 pt-3 sm:px-6">
        <div role="status" className="text-xs text-amber-300 empty:hidden mb-2">{denied && msg.includes("无权访问")?"":msg}</div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {!api && !ai && <>
            <button className="lab-primary" onClick={loadDemo}><Play size={15}/>载入 Python 工作台</button>
            <button className="lab-secondary" onClick={switchToReal}>换成真实行情</button>
          </>}
          {api && demo && <button className="lab-primary" onClick={()=>{setDemo(false);setView("表格")}}>换成真实行情</button>}
          {api && !demo && !unbound && <span className="text-xs text-slate-400">使用个人额度</span>}
          {api && !demo && <button className="lab-primary" disabled={busy || !valid} onClick={query}>
            {busy?"查询中…":unbound?"绑定个人 Key":"运行查询"}
          </button>}
          {ai && <button className="lab-secondary" onClick={()=>choose("api")}>体验 API</button>}
          {unbound && <a className="inline-flex min-h-10 items-center gap-1 text-sm text-sky-300 max-sm:mx-auto"
            href={signup} onClick={()=>!ai && trackLab("signup",id)} target="_blank" rel="noreferrer">
            获取 Key <ArrowUpRight size={15}/>
          </a>}
        </div>
      </footer>
    </dialog>
  );
}
