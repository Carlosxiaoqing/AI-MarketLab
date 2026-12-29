import { PriceBars, displayTime } from "./PriceBars";
import { TemplatePreview } from "./TemplatePreview";
import { decodeBars } from "../services/research";
import { sample } from "./Launchpad";
import { AssistantHub } from "./AssistantHub";
import { useEffect, useRef, useState } from "react";
import "./studio.css";
import {
  ArrowUpRight,
  Copy,
  X,
  Play,
  Share2,
  CandlestickChart,
  Braces,
  Bot,
  LayoutGrid,
  Terminal,
  ChevronRight,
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
    'df["ratio"] = df.volume / df.volume.shift().rolling(5).mean().replace(0, float("nan"))',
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
const sampleBars = sample.map((bar, i) => ({ ...bar, timestamp: preview.timestamp[i] }));
const snapshot = [{symbol:"DEMO", timestamp:preview.timestamp[29],
  last_price:sample[29].close,prev_close:sample[28].close,volume:sample[29].volume}];
const labels: Record<string,string> = {timestamp:"时间戳",symbol:"代码",open:"开盘",high:"最高",low:"最低",close:"收盘",volume:"成交量",prev_close:"昨收",last_price:"最新价"};
const base =
  'import pandas as pd\nprint("DEMO · 30 根合成日线")\ndf = pd.DataFrame(' +
  JSON.stringify(sample) +
  ")\n";
const field = "studio-field mt-1 w-full";
const pages = [
  { id: "average", label: "场景模板", icon: LayoutGrid },
  { id: "api", label: "API 调试", icon: Braces },
  { id: "ai", label: "AI 工具", icon: Bot },
];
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
  const scene = useRef(id === "api" || id === "ai" ? "average" : id);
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
  useEffect(() => {
    if (msg !== "已复制" && !msg.startsWith("剪贴板")) return;
    const timer = window.setTimeout(() => say(""), 2400);
    return () => window.clearTimeout(timer);
  }, [msg]);
  const request = useRef<QuantDashMarketClient | null>(null);
  useEffect(() => {
    trackLab("open", id);
    if (id !== "api" && id !== "ai") scene.current = id;
    return () => request.current?.dispose();
  }, [id]);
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
  const activePage = ai || api ? id : "average";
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
      if (quote) {
        if (!Array.isArray(data) || !data.length || data.some(row => !row || typeof row.symbol !== "string"))
          throw new MarketApiError(422);
      } else {
        // Reject incomplete or duplicate points before graphing or exporting the same rows.
        try { decodeBars(data); } catch { throw new MarketApiError(422); }
      }
      show({ data, ms: Math.round(performance.now() - start) });
      setView("表格");
      trackLab("query", "api");
    } catch (e) {
      if (request.current === c) {
        setDenied(e instanceof MarketApiError && e.status === 403);
        if (e instanceof MarketApiError && e.status === 403) trackLab("denied", "api");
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
        ).sort((a: { timestamp:number }, b: { timestamp:number }) => a.timestamp - b.timestamp);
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
  const share = <button className="studio-text studio-share" onClick={()=>copy("https://quantdash-marketlab.pages.dev/?template="+shareId)}>
    <Share2 size={15}/>{ai?"分享工具页":"分享模板"}
  </button>;
  return (
    <dialog
      ref={dialog}
      aria-label="模板中心"
      onCancel={close}
      className="lab-studio studio-dialog"
    >
      <div className="lab-top studio-head">
        <div role="tablist" aria-label="选择工作区" className="studio-tabs"
          onKeyDown={event => {
            const tabs = Array.from(event.currentTarget.querySelectorAll("button"));
            const index = tabs.indexOf(event.target as HTMLButtonElement);
            const to = {ArrowLeft:index - 1, ArrowRight:index + 1, Home:0, End:tabs.length - 1};
            if (index < 0 || !Object.hasOwn(to, event.key)) return;
            event.preventDefault();
            tabs[(to[event.key as keyof typeof to] + tabs.length) % tabs.length].focus();
          }}>
          {pages.map(({id: page, label, icon: Icon})=>(
            <button key={page} id={"studio-tab-"+page} role="tab"
              aria-selected={activePage===page} tabIndex={activePage===page ? 0 : -1}
              aria-controls="studio-content"
              onClick={()=>{if (page!==activePage) choose(page === "average" ? scene.current : page)}}>
              <Icon size={16} aria-hidden/>{label}
            </button>
          ))}
        </div>
        <button
          className="studio-dismiss"
          aria-label="关闭模板中心"
          onClick={() => { dialog.current?.close(); close(); }}
        >
          <X size={20} />
        </button>
      </div>
      <div ref={content} role="tabpanel" id="studio-content" aria-labelledby={"studio-tab-"+activePage}
        className="lab-scroll studio-body">
        {ai ? <AssistantHub copy={copy}/> : !api ? (
          <div className="studio-templates">
            <div className="studio-choices" role="group" aria-label="选择场景模板">
              {examples.map(([key, title, desc]) => (
                <button
                  key={key}
                  aria-pressed={id === key}
                  onClick={() => choose(key)}
                >
                  <span><strong>{title}</strong><small>{desc}</small></span>
                  <ChevronRight size={16} aria-hidden/>
                </button>
              ))}
            </div>
            <section className="studio-preview">
              <div className="studio-row">
                <h2>{item[1]}</h2>
                <span className="studio-badge"><CandlestickChart size={15}/>模拟数据 · 30 根日线</span>
              </div>
              <p className="studio-muted mt-1 text-sm md:hidden">{item[2]}</p>
              <TemplatePreview key={id} id={id} title={item[1]} days={days} bars={sampleBars}
                action={<button className="studio-text" onClick={()=>copy(item[3])}>
                  <Copy size={14}/>复制代码
                </button>}/>
              <h3 className="mb-2 inline-flex items-center gap-2"><Terminal size={16}/>Python 片段</h3>
              <pre className="studio-code">{item[3]}</pre>
            </section>
          </div>
        ) : (
          <section className="studio-api">
            <div className="studio-row">
              <h2>QuantDash API</h2>
              <div className="studio-switch" role="group" aria-label="数据来源">
                {[true,false].map(sampleMode=><button key={String(sampleMode)} aria-pressed={demo===sampleMode}
                  onClick={()=>{setDemo(sampleMode);setView("表格")}}>
                  {sampleMode?"模拟数据":"真实查询"}
                </button>)}
              </div>
            </div>
            <div className="studio-tabs studio-views" role="group" aria-label="选择查看方式">
              {["表格", "JSON", "Python", "curl", "JavaScript"].map((t) => (
                <button
                  key={t}
                  aria-pressed={view===t}
                  onClick={() => setView(t)}
                >
                  {t}
                </button>
              ))}
            </div>

            <fieldset
              disabled={busy}
              className="studio-param-grid grid grid-cols-2 sm:grid-cols-5"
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
              {demo && !snippet[view] ? <span className="studio-badge self-end min-h-11 sm:col-span-4">{quote?"模拟快照":"30 根模拟日线"} · 免 Key</span> : <>
              <label>
                证券代码
                <input
                  aria-label="证券代码"
                  autoCapitalize="characters"
                  spellCheck={false}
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
            {!demo && <div className="studio-row studio-muted mb-2 text-xs">
              <span>{valid ? market+" · "+access : "请检查证券代码及查询数量"}</span>
              <a className="studio-text" href="https://quantdash.net/pricing/" target="_blank" rel="noreferrer">套餐权限 ↗</a>
            </div>}
            {!demo && !quote && result && rows.length>0 && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm studio-muted">
              <label>分析模板
                <select className="studio-field ml-2" value={selected[0]} onChange={e=>setAnalysis(e.target.value)}>
                  {examples.map(([key,title])=><option key={key} value={key}>{title}{key==="average" ? " 5 / "+days : ""}</option>)}
                </select>
              </label>
              <button className="lab-primary" onClick={()=>{trackLab("load", selected[0]);load(realCode(),"")}}>载入查询结果 · {selected[1]} →</button>

              {selected[0]==="average" && (result ? rows.length : count)<days && <span>{days} 期均线至少需要 {days} 根 K 线。</span>}
            </div>}
            {denied && (
              <div role="alert" className="studio-alert mb-3">
                <p>当前 Key 无法查询 {symbol} 的{quote ? "行情快照" : period + " K 线"}。请核对套餐支持的市场、接口和周期。</p>

                <div className="mt-2 flex flex-wrap gap-4">
                  {(symbol !== "600519.SH" || quote || period !== "1d" || adjust !== "none") &&
                    <button className="underline" onClick={() => {
                      setSymbol("600519.SH"); setPeriod("1d"); setMode("klines");
                      setAdjust("none"); setCount(5); setAnalysis(""); setView("表格");
                    }}>切换到单只 A 股日线</button>}
                  <button className="underline" onClick={() => choose("average")}>试用双均线模板</button>
                  <a className="underline" href="https://quantdash.net/pricing/" target="_blank" rel="noreferrer">查看套餐与权限</a>
                </div>
              </div>
            )}
            {snippet[view] ? (
              <div>
                <div className="studio-row">
                  <span className="studio-muted text-xs">{demo ? "以下代码调用真实接口，需个人 Key" : "使用环境变量读取 Key"}</span>
                  <button className="studio-text" onClick={() => copy(snippet[view])}>
                    <Copy size={14} />复制代码
                  </button>
                </div>
                <pre className="studio-code">{snippet[view]}</pre>
              </div>
            ) : !data ? (
              <p className="studio-empty" aria-live="polite">
                {busy?"正在获取行情…":denied?"请调整市场、周期或接口后重试":unbound?"绑定个人 Key 后可查询":"等待查询"}
              </p>
            ) : view === "JSON" ? (
              <pre className="studio-code mt-3 max-h-72">
                {JSON.stringify(data, null, 2)}
              </pre>
            ) : (
              <>
                {!demo && result && <p className="studio-badge mt-3" role="status">真实行情 · {symbol} · {rows.length} 条 · {result.ms} ms</p>}
                {!quote && (
                  result ? <TemplatePreview key={selected[0] + analysis} id={selected[0]} title={selected[1]}
                    days={days} live bars={rows} initialRaw={!analysis} /> : <PriceBars bars={rows} />
                )}
                <div className="studio-results mt-3 max-h-60" tabIndex={0} role="region" aria-label="行情明细">
                  <table>
                    <thead className="sticky top-0 z-10">
                      <tr>
                        <th>北京时间<span className="block studio-muted">UTC+8</span></th>
                        {columns.map((k) => (
                          <th className="p-2" key={k}>
                            <span className="block studio-muted">{labels[k]}{k==="timestamp"?" (ms)":""}</span>{k}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i}>
                          <td>{displayTime(r.timestamp).split(" ").map((part,j)=><span key={j} className="max-sm:block">{j===1 ? " " : ""}{part}</span>)}</td>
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
      </div>
      <footer className="lab-actions studio-footer">
        <div role="status" className="studio-toast">{denied && msg.includes("无权访问") ? "" : msg}</div>
        <div className="studio-utils">
          {share}
          {api && !unbound && !demo && <button className="studio-text" onClick={openKey}>管理 Key</button>}
          {unbound && <a className="studio-text" href={signup} onClick={()=>trackLab("signup",id)}
            target="_blank" rel="noreferrer">获取 Key <ArrowUpRight size={15}/></a>}
        </div>
        <div className="studio-launch">
          {!api && !ai && <>
            <button className="lab-primary" onClick={loadDemo}><Play size={15}/>载入 Python 工作台</button>
            <button className="lab-secondary" onClick={switchToReal}>换成真实行情</button>
          </>}
          {api && demo && <button className="lab-primary" onClick={()=>{setDemo(false);setView("表格")}}>换成真实行情</button>}
          {api && !demo && !unbound && <span className="text-xs studio-muted">使用个人额度</span>}
          {api && !demo && <button className="lab-primary" disabled={busy || !valid} onClick={query}>
            {busy?"查询中…":unbound?"绑定个人 Key":"运行查询"}
          </button>}
          {ai && <button className="lab-secondary" onClick={()=>choose("api")}>体验 API</button>}
        </div>
      </footer>
    </dialog>
  );
}
