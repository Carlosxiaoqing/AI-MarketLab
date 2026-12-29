import { useEffect, useRef, useState } from "react";
import "./studio.css";
import {
  Activity,
  ArrowLeftRight,
  ChartSpline,
  BookOpen,
  ListFilter,
  Download,
  KeyRound,
  X,
  Share2,
  Copy,
  ChevronRight,
  ArrowLeft,
} from "lucide-react";
import {
  adapterCode,
  migrations,
  repo,
  studies,
  indicators,
  decodeBars,
  pythonFrame,
  mapping,
  type Bar,
} from "../services/research";
import {
  QuantDashMarketClient,
  MarketApiError,
} from "../services/authenticatedMarketService";
import { signupUrl, trackLab } from "../services/labEvents";
import { TemplatePreview } from "./TemplatePreview";
import { PriceBars, displayTime } from "./PriceBars";
import { sample } from "./Launchpad";

const tools = [
  {
    id: "migration",
    name: "AKShare 迁移",
    desc: "五组代码与字段对照",
    icon: ArrowLeftRight,
  },
  {
    id: "indicators",
    name: "技术指标",
    desc: "MACD、KDJ、RSI 等",
    icon: ChartSpline,
  },
  { id: "cases", name: "策略案例", desc: "交叉、回撤与放量", icon: BookOpen },
  {
    id: "screener",
    name: "股票筛选",
    desc: "按涨跌幅和价格筛选",
    icon: ListFilter,
  },
  {
    id: "download",
    name: "数据导出",
    desc: "CSV 与 Excel 工作簿",
    icon: Download,
  },
  {
    id: "access",
    name: "权限与额度",
    desc: "验证接口与查看用量",
    icon: KeyRound,
  },
];
export function toolFromURL() {
  const id = new URLSearchParams(location.search).get("tool");
  return tools.find((t) => t.id === id)?.id || "";
}
export function ToolCards({ open, onOpenUnusual }: { open: (id: string) => void; onOpenUnusual?: () => void }) {
  const groups = [
    { title: "行情与策略", ids: ["screener", "unusual", "indicators", "cases"] },
    { title: "数据与接口", ids: ["migration", "download", "access"] },
  ];
  const entries = onOpenUnusual
    ? [...tools, { id: "unusual", name: "异动空间", desc: "沪深北 A 股异动阈值", icon: Activity }]
    : tools;
  return (
    <div className="studio-tools">
      {groups.map(({ title, ids }) => (
        <section key={title}>
          <h2>{title}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ids.map(id => {
              const entry = entries.find(item => item.id === id);
              if (!entry) return null;
              const { name, desc, icon: Icon } = entry;
              return (
                <button key={id} data-tool={id} onClick={() => id === "unusual" ? onOpenUnusual?.() : open(id)}
                  className="studio-tool">
                  <Icon size={21} aria-hidden/>
                  <span><strong>{name}</strong>
                    <small>{desc}</small>
                  </span>
                  <ChevronRight size={16} aria-hidden/>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
type Quote = { symbol: string; last_price: number; prev_close: number };
const quotes: Quote[] = [23, 40, 15, 65, 37, 125].map((p, i) => ({
  symbol: "DEMO-0" + (i + 1),
  prev_close: p,
  last_price: +(p * [1.02, 0.96, 1.05, 1, 0.99, 1.01][i]).toFixed(2),
}));
const validSymbol = /^[A-Z0-9][A-Z0-9.-]{0,13}\.(SH|SZ|BJ|HK|US)$/;
const mockBars = (minute: boolean) =>
  sample.map(({ day, ...bar }) => ({
    ...bar,
    timestamp: minute
      ? Date.UTC(2025, 0, 2, 1, 30 + day * 5 + (day > 24 ? 90 : 0))
      : Date.UTC(2025, 0, day, 7),
    amount: Math.round(bar.close * bar.volume),
  }));
function download(rows: Bar[], label: string) {
  const fields = Object.keys(rows[0]) as (keyof Bar)[];
  const lines = [
    ["标的", "北京时间", ...fields],
    ...rows.map((r) => [
      label,
      displayTime(r.timestamp),
      ...fields.map((f) => r[f]),
    ]),
  ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff" + lines.map((line) => line.join(",")).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  a.download = label + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Screen({ data }: { data: Quote[] }) {
  const [min, setMin] = useState("0"),
    [max, setMax] = useState("");
  const results = data
    .map((q) => ({
      ...q,
      pct: +((q.last_price / q.prev_close - 1) * 100).toFixed(2),
    }))
    .filter(
      (q) =>
        (!min || q.pct >= Number(min)) && (!max || q.last_price <= Number(max)),
    )
    .sort((a, b) => b.pct - a.pct);
  return (
    <div>
      <div className="grid grid-cols-2 items-end gap-3">
        <label>
          最低涨跌幅 (%)
          <input
            type="number"
            step="0.1"
            value={min}
            onChange={(e) => setMin(e.target.value)}
          />
        </label>
        <label>
          最新价上限（当地货币）
          <input
            type="number"
            min="0"
            placeholder="不限"
            value={max}
            onChange={(e) => setMax(e.target.value)}
          />
        </label>
      </div>
      <div className="studio-row my-2">
        <p aria-live="polite" className="studio-muted text-xs">
          符合条件 {results.length} / {data.length} · 按涨跌幅从高到低
        </p>
        <button className="studio-text" onClick={()=>{ setMin("0"); setMax("") }}>重置条件</button>
      </div>
      <div className="studio-results">
      <table>
        <thead>
          <tr>
            <th className="text-left">代码</th>
            <th>最新价</th>
            <th>较昨收</th>
          </tr>
        </thead>
        <tbody>
          {results.map((q) => (
            <tr key={q.symbol}>
              <td className="py-2 text-left">{q.symbol}</td>
              <td>{q.last_price}</td>
              <td className={q.pct > 0 ? "text-[#b34439]" : q.pct < 0 ? "text-[#087d6b]" : ""}>
                {q.pct > 0 ? "+" : ""}{q.pct}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!results.length && <p className="studio-empty">没有符合条件的股票，请调整筛选条件。</p>}
      </div>
    </div>
  );
}
type Props = {
  initial: string;
  apiKey: string;
  suspended: boolean;
  close: () => void;
  openKey: () => void;
  load: (code: string, id: string, choice: string, live: boolean) => void;
};
let requests = 0;
export function Research({
  initial,
  apiKey,
  suspended,
  close,
  openKey,
  load,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [start, resume] = initial.split(":");
  const [id, setId] = useState(start);
  const lastTool = useRef("");
  const tool = tools.find((t) => t.id === id);
  const [message, say] = useState("");
  useEffect(() => {
    const dialog = modal.current;
    if (!suspended) dialog?.showModal();
    return () => dialog?.close();
  }, [suspended]);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
    say("");
    if (!tool && lastTool.current) {
      body.current?.querySelector<HTMLButtonElement>('[data-tool="' + lastTool.current + '"]')?.focus();
      lastTool.current = "";
    }
    if (tool) trackLab("open", id);
  }, [id]);
  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => say(""), 2500);
      return () => clearTimeout(timer);
    }
  }, [message]);
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      say("已复制");
    } catch {
      say("请手动复制所选内容");
    }
  }
  return (
    <dialog
      ref={modal}
      onCancel={close}
      aria-label="研究工具"
      className="lab-studio studio-dialog"
    >
      <div className="lab-top studio-head">
        {tool && <button type="button" className="studio-dismiss" aria-label="全部研究工具"
          onClick={() => { lastTool.current = id; setId("all"); }}><ArrowLeft size={18}/></button>}
        <strong className={tool?"hidden md:block font-semibold":"text-base"}>研究工具</strong>
        {tool && (
          <select
            aria-label="切换工具"
            className="studio-field min-w-0 md:hidden"
            value={id}
            onChange={(e) => setId(e.target.value)}
          >
            {tools.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        <button
          className="studio-dismiss ml-auto"
          aria-label="关闭研究工具"
          onClick={() => { modal.current?.close(); close(); }}
        >
          <X size={19} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        {tool && (
          <nav className="studio-sidebar hidden md:block" aria-label="切换研究工具">
            {tools.map(({ id: k, name, icon: Icon }) => (
              <button
                key={k}
                onClick={() => setId(k)}
                aria-pressed={id === k}
              >
                <Icon size={17} />
                {name}
              </button>
            ))}
          </nav>
        )}
        <div
          ref={body}
          className="lab-scroll studio-body"
        >
          {tool ? (
            <Task
              key={id}
              resume={id === start ? resume : undefined}
              {...{ id, apiKey, copy, load, openKey, say }}
            />
          ) : (
            <ToolCards open={setId} />
          )}
        </div>
      </div>
      <div role="status" className="studio-toast research-toast">{message}</div>
    </dialog>
  );
}

function Task({
  resume,
  id,
  apiKey,
  copy,
  load,
  openKey,
  say,
}: Pick<Props, "apiKey" | "load" | "openKey"> & {
  resume?: string;
  id: string;
  copy: (text: string) => void;
  say: (m: string) => void;
}) {
  const migration = id === "migration",
    screen = id === "screener",
    access = id === "access",
    exporting = id === "download";
  const choices: Record<string, string[]> =
    id === "cases" ? studies : id === "indicators" ? indicators : {};
  const options = migration
    ? migrations.map(([k, name]) => [k, name])
    : Object.keys(choices).map((k) => [k, id === "cases" ? choices[k][0] : k]);
  const [choice, pick] = useState(
    () =>
      options.find(
        ([k]) =>
          k === (resume ?? new URLSearchParams(location.search).get("case")),
      )?.[0] ||
      options[0]?.[0] ||
      "",
  );
  const entry = migrations.find((m) => m[0] === choice) || migrations[0];
  const [ticker, setTicker] = useState(
    screen ? "600519.SH,601318.SH,600036.SH" : "600519.SH",
  );
  const [interval, setIntervalValue] = useState("1d"),
    [adjust, setAdjust] = useState("none"),
    [count, setCount] = useState("60");
  const period = migration ? (choice === "minute" ? "5m" : "1d") : interval;
  const symbols = [
    ...new Set(
      (migration ? entry[4] : ticker)
        .trim()
        .toUpperCase()
        .split(/[,，\s]+/),
    ),
  ];
  const symbol = symbols[0];
  const snapshot = screen || period === "quotes";
  const market = (s: string) =>
    s
      .split(".")
      .at(-1)
      ?.replace(/^(SH|SZ|BJ)$/, "CN");
  const valid =
    symbols.length <= (screen ? 20 : 1) &&
    symbols.every((s) => validSymbol.test(s) && market(s) === market(symbol));
  const [state, setState] = useState<"demo" | "loading" | "live" | "error">(
    "demo",
  );
  const [bars, setBars] = useState<Bar[]>([]),
    [stocks, setStocks] = useState<Quote[]>([]);
  const [notice, report] = useState("");
  const params = useRef<HTMLElement>(null);
  useEffect(() => {
    if (resume !== undefined)
      requestAnimationFrame(() =>
        params.current?.scrollIntoView({ block: "center" }),
      );
  }, [resume]);
  const output = useRef<HTMLDivElement>(null);
  const req = useRef<QuantDashMarketClient | null>(null);
  const live = state === "live",
    busy = state === "loading";
  const rows = live ? bars : mockBars(period === "5m");
  const label = live ? symbol : "DEMO";
  const info = choices[choice];
  const [old, newCode] = adapterCode(entry, adjust);
  const link =
    "https://quantdash-marketlab.pages.dev/?tool=" +
    id +
    (choice ? "&case=" + choice : "");
  const computation = migration
    ? mapping(entry, live)
    : exporting
      ? `df.insert(0,"标的","${label}")
df.to_excel("${label}.xlsx",index=False)`
      : info?.[2] || "";
  const code =
    pythonFrame(
      rows,
      live
        ? "真实行情 · " + symbol + " · " + period + " · " + adjust
        : "DEMO · 模拟数据",
    ) +
    computation +
    "\nprint(df.tail(10).to_string(index=False))";
  function reset() {
    req.current?.dispose();
    req.current = null;
    setState("demo");
    setBars([]);
    setStocks([]);
    report("");
    say("");
  }
  useEffect(() => {
    reset();
    return () => req.current?.dispose();
  }, [apiKey]);
  async function query() {
    if (!apiKey.trim() || !valid || busy) return;
    const client = new QuantDashMarketClient(apiKey);
    req.current = client;
    setState("loading");
    report("");
    say("");
    requests++;
    try {
      const data = await client.playground(
        snapshot ? "quotes" : "klines",
        snapshot
          ? { symbols: symbols.join(",") }
          : { symbol, period, adjust, count: access ? "1" : count },
      );
      if (req.current !== client) return;
      if (snapshot) {
        if (!Array.isArray(data)) throw new MarketApiError(422);
        const list = symbols
          .map((s) => data.find((q) => q?.symbol === s))
          .filter(
            (q) =>
              Number.isFinite(q?.last_price) &&
              q.last_price > 0 &&
              Number.isFinite(q.prev_close) &&
              q.prev_close > 0,
          );
        if (!list.length && !access) throw new MarketApiError(422);
        setStocks(list);
        const missing = symbols.filter(
          (s) => !list.some((q) => q.symbol === s),
        );
        report(missing.length ? "缺少可计算的快照：" + missing.join("、") : "");
      } else if (!access) setBars(decodeBars(data));
      if (
        access &&
        !snapshot &&
        (!Array.isArray(data?.timestamp) || !data.timestamp.length)
      )
        throw new MarketApiError(422);
      if (access && snapshot && !data.some((q: Quote) => q?.symbol === symbol))
        throw new MarketApiError(422);
      if (access)
        report(symbol + " · " + period + " 请求通过，仅代表本次接口与参数。");
      setState("live");
      requestAnimationFrame(() =>
        output.current?.scrollIntoView({ block: "start" }),
      );
      trackLab("query", id);
    } catch (e) {
      if (req.current !== client) return;
      if (e instanceof MarketApiError && e.status === 403) trackLab("denied", id);
      report(
        e instanceof MarketApiError
          ? e.message +
              (e.status === 429
                ? " 建议 " + Math.ceil(e.retryMs / 1000) + " 秒后重试。"
                : "")
          : "数据为空、字段异常或网络不可用，请检查参数。",
      );
      setState("error");
    } finally {
      client.dispose();
      if (req.current === client) req.current = null;
    }
  }
  return (
    <div className="research space-y-4 text-sm">
      <div className="research-head flex flex-wrap items-center justify-end gap-2 md:justify-between">
        <h2 className="sr-only md:not-sr-only md:mr-3">
          {tools.find((t) => t.id === id)?.name}
        </h2>
      {!access && (
        <button
          className="studio-text mr-auto"
          onClick={() => {
            params.current?.scrollIntoView({ block: "center" });
            params.current?.focus({ preventScroll:true });
          }}
        >
          {apiKey ? "查询参数 ↓" : "真实行情 ↓"}
        </button>
      )}
        <button
          className="studio-text ml-auto"
          onClick={() => copy(link)}
        >
          <Share2 size={14} />
          分享{choice ? "案例" : "工具"}
        </button>
      </div>
      {options.length > 0 && (
        <div className="studio-options" role="group" aria-label="选择案例">
          {options.map(([k, name]) => (
            <button
              key={k}
              aria-pressed={choice === k}
              onClick={() => {
                if (k !== choice) {
                  reset();
                  pick(k);
                }
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {!screen && !access && <div ref={output} className="flex flex-wrap items-center gap-2 scroll-mt-16">
        <button className="lab-primary" disabled={busy || state === "error"}
          onClick={() => {
            trackLab("load", id);
            load(code, id, choice, live);
          }}>
          {exporting ? "载入 Excel 导出脚本" : migration ? "载入字段转换练习" : "载入 Python 计算"}
        </button>
        {exporting && <button className="lab-secondary" disabled={busy || state === "error"}
          onClick={() => download(rows, label)}>下载 CSV</button>}
        {(live || state === "demo") && <span className="studio-muted text-xs">
          {live ? symbol + " · " + period + " · " + rows.length + " 根" : "使用模拟数据"}
        </span>}
      </div>}
      {info && (
        <section className="studio-card research-explanation">
          <h3>{info[0]}</h3>
          <p className="mt-1 studio-muted">{info[1]}</p>

          <details className="mt-3">
            <summary>查看计算代码</summary>
            <pre>{computation}</pre>
          </details>

        </section>
      )}
      {migration && (
        <>
          <div className="flex flex-wrap gap-3">
            <a href={repo} target="_blank" rel="noreferrer">
              迁移仓库 ↗
            </a>
            <a
              href={repo + "/blob/main/docs/matrix.md"}
              target="_blank"
              rel="noreferrer"
            >
              兼容矩阵 ↗
            </a>
          </div>
          <details>
            <summary>本地安装与环境配置</summary>
            <p>
              本地先安装适配器并设置环境变量
              QUANTDASH_API_KEY。下方示例按当地日期查询，网页仅用最近若干根 K
              线演示字段转换。
            </p>
            <pre>
              python -m pip install "quantdash-akshare-adapter[live] @ git+
              {repo}.git@19b4a6d8dcf872d9b4a36ea13129a79be3cb14ed"
            </pre>
          </details>
          {[old, newCode].map((source, i) => (
            <details key={i}>
              <summary>
                {i ? "QuantDash 适配器" : "AKShare 原调用"} · {entry[i + 2]}
              </summary>
              <pre>{source}</pre>
              <button
                className="studio-text mt-2"
                onClick={() => copy(source)}
              >
                <Copy size={14} />
                复制{i ? "迁移代码" : "原代码"}
              </button>
            </details>
          ))}
          <button className="lab-secondary" onClick={() => copy(newCode)}>
            <Copy size={14} />
            复制适配器代码
          </button>
          <details>
            <summary>字段对照</summary>
            <p className="mt-2 studio-muted">{entry[5]} → {entry[4]} · timestamp → {choice === "minute" ? "时间" : "日期"}（{entry[6]}） · close → 收盘 · volume → 成交量（原始单位）</p>
          </details>
        </>
      )}

      {access && (
        <div className="studio-card">
          <h3 className="font-semibold">
            本页研究工具已发起 {requests} 次行情请求
          </h3>
          <p className="my-2 text-sm studio-muted">
            含失败请求，刷新清零。账户额度请到控制台查看。
          </p>
          <a
            href="https://quantdash.net/dashboard/"
            target="_blank"
            rel="noreferrer"
          >
            打开账户控制台 ↗
          </a>
        </div>
      )}
      {!access && (state === "demo" || live) && (
        <section className="studio-card space-y-3">
          <h3 className="studio-badge">
            {live
              ? "真实行情 · " +
                (screen
                  ? "股票快照"
                  : symbol + " · " + period + " · " + rows.length + " 根")
              : "模拟数据"}
          </h3>
          {screen ? (
            <div ref={output} className="scroll-mt-16"><Screen data={live ? stocks : quotes} /></div>
          ) : (
            <>

              {info ? <TemplatePreview key={choice + label + period} bars={rows} id={choice}
                title={info[0]} live={live}/> : <PriceBars key={label + period} bars={rows} />}
            </>
          )}
        </section>
      )}
      <section
        ref={params}
        tabIndex={-1}
        aria-label={access ? "验证接口权限" : "真实行情"}
        className="studio-card space-y-3"
      >
        <div className="flex items-center justify-between">
          <strong>{access ? "验证接口权限" : "真实行情"}</strong>
          <a
            href="https://quantdash.net/pricing/"
            target="_blank"
            rel="noreferrer"
          >
            核对套餐 ↗
          </a>
        </div>
        <div className="grid grid-cols-2 items-end gap-3">
          {migration ? (
            <label>
              示例代码
              <input readOnly value={symbol} />
            </label>
          ) : (
            <label className={screen ? "col-span-2" : ""}>
              {screen ? "证券代码 · 同市场最多 20 只，逗号分隔" : "证券代码"}
              {screen ? (
                <textarea
                  rows={2}
                  maxLength={380}
                  value={ticker}
                  onChange={(e) => {
                    reset();
                    setTicker(e.target.value);
                  }}
                />
              ) : (
                <input
                  autoCapitalize="characters"
                  maxLength={18}
                  value={ticker}
                  onChange={(e) => {
                    reset();
                    setTicker(e.target.value);
                  }}
                />
              )}
            </label>
          )}
          {!screen && !migration && (
            <label>
              查询周期
              <select
                value={period}
                onChange={(e) => {
                  reset();
                  setIntervalValue(e.target.value);
                }}
              >
                {["1d", "5m", "1m", "1w", ...(access ? ["quotes"] : [])].map(
                  (p) => (
                    <option key={p} value={p}>
                      {p === "quotes" ? "实时快照" : p}
                    </option>
                  ),
                )}
              </select>
            </label>
          )}
          {!snapshot && (
            <label>
              价格口径
              <select
                value={adjust}
                onChange={(e) => {
                  reset();
                  setAdjust(e.target.value);
                }}
              >
                <option value="none">不复权</option>
                <option value="forward">前复权 qfq</option>
                <option value="backward">后复权 hfq</option>
              </select>
            </label>
          )}
          {!snapshot && !access && (
            <label>
              请求根数
              <select
                value={count}
                onChange={(e) => {
                  reset();
                  setCount(e.target.value);
                }}
              >
                {[30, 60, 100, 240].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {apiKey ? (
            <button
              disabled={busy || !valid}
              className="lab-primary"
              onClick={query}
            >
              {busy ? "查询中…" : access ? "发送测试请求" : "查询真实行情"}
            </button>
          ) : (
            <>
              <button className="lab-primary" onClick={openKey}>
                绑定个人 Key
              </button>
              <a
                href={signupUrl(id)}
                onClick={() => trackLab("signup", id)}
                target="_blank"
                rel="noreferrer"
              >
                注册获取 Key ↗
              </a>
            </>
          )}
          {state !== "demo" && !access && (
            <button className="lab-secondary" onClick={reset}>
              返回模拟
            </button>
          )}
        </div>
        {!valid && <p role="alert" className="studio-alert">请检查证券代码、市场和数量</p>}
        {notice && (
          <p role="alert" className={live ? "studio-feedback" : "studio-alert"}>
            {notice}
          </p>
        )}
      </section>
    </div>
  );
}
