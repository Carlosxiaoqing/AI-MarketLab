import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Copy,
  X,
  Play,
  Share2,
  Terminal,
  CandlestickChart,
} from "lucide-react";
import {
  QuantDashMarketClient,
  MarketApiError,
} from "../services/authenticatedMarketService";
import { signupUrl, trackLab } from "../services/labEvents";

const examples = [
  [
    "average",
    "双均线",
    "比较 5 日与 20 日趋势",
    'df["MA5"] = df.close.rolling(5).mean()\ndf["MA20"] = df.close.rolling(20).mean()',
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
const sample = Array.from({ length: 30 }, (_, i) => {
  const open = +(23 + i * 0.16 + Math.sin(i * 0.57)).toFixed(2),
    close = +(open + Math.cos(i * 0.9) * 0.55).toFixed(2);
  return {
    day: i + 1,
    open,
    close,
    high: +(Math.max(open, close) + 0.24).toFixed(2),
    low: +(Math.min(open, close) - 0.24).toFixed(2),
    volume: 10000 + i * 40 + (i % 7) * 550,
  };
});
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
function Candles({ bars }: { bars: typeof sample }) {
  const series = bars.slice(-50);
  if (!series.length) return null;
  const hi = Math.max(...series.map((b) => b.high)),
    lo = Math.min(...series.map((b) => b.low)),
    w = 500 / series.length;
  const y = (p: number) => 8 + (94 * (hi - p)) / (hi - lo || 1);
  return (
    <svg
      viewBox="0 0 500 110"
      className="w-full my-4 bg-slate-950/50 rounded-xl"
      role="img"
      aria-label="蜡烛图"
    >
      {[18, 55, 92].map((i) => (
        <path key={i} d={"M0 " + i + "h500"} stroke="#233048" />
      ))}
      {series.map((b, i) => (
        <g
          key={i}
          transform={"translate(" + (i + 0.5) * w + " 0)"}
          stroke={b.close >= b.open ? "#fc8181" : "#34d399"}
        >
          <title>
            {b.day} · {b.close}
          </title>
          <path d={"M0 " + y(b.high) + "V" + y(b.low)} />
          <path
            strokeWidth={Math.min(w * 0.56, 10)}
            d={
              "M0 " +
              y(b.open) +
              "V" +
              (y(b.close) === y(b.open) ? y(b.open) + 1 : y(b.close))
            }
          />
        </g>
      ))}
    </svg>
  );
}
export function Studio({
  apiKey,
  close,
  openKey,
  load,
}: {
  apiKey: string;
  close: () => void;
  openKey: () => void;
  load: (code: string, template: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const initial = new URLSearchParams(location.search).get("template");
  const [id, choose] = useState(
    initial === "api" || examples.some((x) => x[0] === initial)
      ? initial!
      : "average",
  );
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
    dialog.current?.showModal();
    trackLab("open", id);
    return () => request.current?.dispose();
  }, []);
  useEffect(() => {
    request.current?.dispose();
    request.current = null;
    show(null);
    setDenied(false);
    say("");
    setBusy(false);
  }, [id, mode, symbol, period, count, adjust, apiKey]);
  const api = id === "api",
    item = examples.find((x) => x[0] === id) || examples[0];
  const quote = mode === "quotes";
  const valid =
    /^[A-Z0-9.-]{1,14}\.(SH|SZ|BJ|HK|US)$/.test(symbol) &&
    Number.isInteger(count) &&
    count > 0 &&
    count <= 100;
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
    if (!apiKey) {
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
  const data = result?.data;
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
  return (
    <dialog
      ref={dialog}
      aria-label="模板中心"
      onCancel={close}
      className="m-auto w-[min(940px,96vw)] max-h-[90dvh] overflow-auto rounded-2xl border border-slate-700 bg-[#0e1627] text-slate-100 shadow-2xl backdrop:bg-black/70"
    >
      <div className="sticky top-0 z-10 flex items-center p-4 border-b border-slate-800 bg-[#0e1627] gap-2">
        <button
          className={api ? secondary : action}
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
        <button
          className="ml-auto p-2"
          aria-label="关闭模板中心"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div className="p-4 sm:p-6">
        {!api ? (
          <div className="grid gap-5 md:grid-cols-[220px_1fr]">
            <div className="grid grid-cols-2 md:grid-cols-1 gap-2">
              {examples.map(([key, title, desc]) => (
                <button
                  key={key}
                  aria-pressed={id === key}
                  onClick={() => choose(key)}
                  className={
                    "text-left p-3 rounded-xl border " +
                    (id === key
                      ? "border-blue-500 bg-blue-500/10"
                      : "border-slate-800 hover:bg-slate-800")
                  }
                >
                  <strong className="text-sm">{title}</strong>
                  <span className="block text-xs mt-1 text-slate-400">
                    {desc}
                  </span>
                </button>
              ))}
            </div>
            <section className="min-w-0">
              <div className="flex gap-2 items-center text-teal-300 text-xs">
                <CandlestickChart size={17} />免 Key · 30 根合成日线
              </div>
              <h2 className="text-2xl font-semibold mt-3">{item[1]}</h2>
              <Candles bars={sample} />
              <pre className="text-xs text-sky-200 bg-slate-950 p-4 rounded-xl overflow-auto leading-6">
                {item[3]}
              </pre>
              <p className="my-4 text-sm text-slate-400">
                在浏览器中打开完整代码后点击运行。模拟结果仅供练习，未计入交易成本。
              </p>
              <button
                className={action}
                onClick={() => {
                  trackLab("load", id);
                  load(base + item[3] + "\nprint(df.tail(10))", id);
                }}
              >
                <Play size={15} />
                载入 Python 工作台
              </button>
            </section>
          </div>
        ) : (
          <section>
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <Terminal size={21} />
              QuantDash API
            </h2>
            <fieldset
              disabled={busy}
              className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs text-slate-400 my-5"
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
            </fieldset>
            <button
              className={action}
              disabled={busy || !valid}
              onClick={query}
            >
              {busy ? "查询中…" : apiKey ? "运行查询" : "设置 Key 后查询"}
            </button>
            <p className="text-xs text-slate-400 my-3">
              {valid
                ? "示例代码可直接查看。真实查询消耗个人额度，分钟线与跨市场需对应权限。"
                : "请填写含市场后缀的代码和有效数量。"}{" "}
              <a
                className="text-blue-300"
                href="https://quantdash.net/pricing/"
                target="_blank"
                rel="noreferrer"
              >
                查看权限
              </a>
            </p>
            {denied && (
              <div role="alert" className="mb-3 rounded-lg bg-amber-950/40 p-3 text-sm text-amber-100">
                <p>当前 Key 无法查询 {symbol} 的{quote ? "行情快照" : period + " K 线"}。请核对套餐支持的市场、接口和周期。</p>
                <p className="mt-1">仍可复制示例代码，或用 30 根合成日线练习，无需 Key。</p>
                <div className="mt-2 flex flex-wrap gap-4">
                  <button className="underline" onClick={() => choose("average")}>试用双均线模板</button>
                  <a className="underline" href="https://quantdash.net/pricing/" target="_blank" rel="noreferrer">查看套餐与权限</a>
                </div>
              </div>
            )}
            <div className="flex gap-1 flex-wrap border-b border-slate-700">
              {["表格", "JSON", "Python", "curl", "JavaScript"].map((t) => (
                <button
                  key={t}
                  className={
                    "p-2 text-sm " +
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
            ) : !result ? (
              <p className="p-6 text-sm text-slate-400">
                等待查询 · 示例代码不含个人密钥
              </p>
            ) : view === "JSON" ? (
              <pre className="p-4 text-xs overflow-auto max-h-72">
                {JSON.stringify(data, null, 2)}
              </pre>
            ) : (
              <>
                <p className="text-xs my-2">
                  {rows.length} 条 · {result.ms} ms · 时间为 Unix 毫秒
                </p>
                {!quote && (
                  <Candles
                    bars={rows.map((r) => ({ ...r, day: r.timestamp }))}
                  />
                )}
                <div className="overflow-auto max-h-60">
                  <table className="text-xs text-right w-full">
                    <thead>
                      <tr>
                        {columns.map((k) => (
                          <th className="p-2" key={k}>
                            {k}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr className="border-t border-slate-800" key={i}>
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
        <footer className="mt-5 border-t border-slate-800 pt-4 flex items-center gap-3 flex-wrap text-sm">
          <button
            className={secondary}
            onClick={() => copy("https://quantdash-marketlab.pages.dev/?template=" + id)}
          >
            <Share2 size={15} />
            分享模板
          </button>
          <span role="status" className="text-amber-300">
            {denied && msg.includes("无权访问") ? "" : msg}
          </span>
          <a
            className="ml-auto flex gap-1 items-center text-sky-300"
            href={signup}
            onClick={() => trackLab("signup", id)}
            target="_blank"
            rel="noreferrer"
          >
            获取真实行情 Key <ArrowUpRight size={15} />
          </a>
        </footer>
      </div>
    </dialog>
  );
}
