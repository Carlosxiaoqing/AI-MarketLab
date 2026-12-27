import { useState } from "react";
import type { Bar } from "../services/research";
import { calculatePreview, type Preview } from "../utils/templatePreview";
import { PriceBars, displayTime } from "./PriceBars";

const colors = ["#3167dc", "#c77c19", "#9060b3"];

function MetricChart({ model, bars, name }: { model: Preview; bars: Bar[]; name: string }) {
  const { curves, bins, baseline, decimals = 2, unit = "" } = model;
  const [cursor, setCursor] = useState<number | null>(null);
  const length = curves[0].values.length;
  const most = bins ? curves[0].values.indexOf(Math.max(...curves[0].values as number[])) : length - 1;
  const index = Math.min(length - 1, cursor ?? most);
  const values = curves.flatMap(c => c.values).filter((v): v is number => v !== null && Number.isFinite(v));
  if (!values.length) return <p className="studio-empty">样本不足或没有有效值。{model.note}</p>;
  if (baseline != null) values.push(baseline);
  if (curves.some(c => c.style === "bar")) values.push(0);
  const min = Math.min(...values), max = Math.max(...values);
  const pad = max !== min ? 0 : Math.max(Math.abs(max) * .02, .01);
  const span = max - min + 2 * pad;
  const step = 560 / length;
  const x = (i: number) => (i + .5) * step;
  const y = (v: number) => 8 + (max + pad - v) * 120 / span;
  const stamp = (i: number) => {
    if (bins) return bins[i];
    const time = displayTime(bars[i].timestamp);
    return time.endsWith(" 08:00:00") || time.endsWith(" 15:00:00") ? time.slice(0,10) : time.slice(0,16);
  };
  const label = (v: number | null) => v === null ? "—" : v.toFixed(decimals) + unit;
  const point = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const value = Math.floor((event.clientX - bounds.left) / bounds.width * length);
    setCursor(Math.max(0, Math.min(length - 1, value)));
  };
  const ticks = bins ? [max, ...(max >= 2 ? [Math.round(max/2)] : []), 0] :
    [max + pad, (max + min) / 2, min - pad];
  const meta = model.detail?.[index] || (bins ? "收益区间" : (index + 1) + " / " + length);
  return <section className="metric-chart" aria-label={name + "结果"}>
    <div className="metric-readout">
      {curves.map(({ name, values }, j) => <span key={name}>
        <i style={{ background: colors[j] }}/>{name} <b>{label(values[index])}</b>
      </span>)}
    </div>
    <div className="metric-grid">
      <div className="metric-plot" tabIndex={0} role="slider" aria-label={name + (bins ? "收益区间" : "逐期数值")}
        aria-valuemin={1} aria-valuemax={length} aria-valuenow={index + 1}
        aria-valuetext={[stamp(index), ...curves.map(c => c.name + " " + label(c.values[index])), meta].join("，")}
        onPointerMove={point} onPointerDown={point}
        onKeyDown={e => {
          const keys: Record<string,number> = { Home: 0, End: length - 1, ArrowLeft: index-1, ArrowRight: index+1,
            ArrowUp: index+1, ArrowDown: index-1 };
          if (!Object.hasOwn(keys, e.key)) return;
          e.preventDefault();
          setCursor(Math.max(0, Math.min(length - 1, keys[e.key])));
        }}>
        <svg viewBox="0 0 560 136" preserveAspectRatio="none" aria-hidden="true">
          {ticks.map(v => <path key={v} d={"M0 "+y(v)+"h560"} stroke="#e2e7f0" vectorEffect="non-scaling-stroke"/>)}
          {curves.map(({name, style, values}, j) => style === "bar" &&
            <g key={name} fill={colors[j]}>
              {values.map((v, i) => v != null && <rect key={i} x={x(i) - step*.36} width={step*.72}
                y={Math.min(y(0),y(v))} height={Math.abs(y(0)-y(v))} rx={Math.min(2,step/6)}
                opacity={i === index ? 1 : .5} />)}
            </g>)}
          {baseline != null && <path d={"M0 "+y(baseline)+"h560"} stroke="#899cc0" strokeDasharray="4 4" vectorEffect="non-scaling-stroke"/>}
          {curves.map(({name, values, style}, j) => {
            if (style === "bar") return null;
            const line = values.map((v, i) => v == null ? "" :
              (values[i-1] == null ? "M" : "L") + x(i) + " " + y(v)).join(" ");
            return <g key={name}>
              {style === "area" && <path d={line+"L"+x(length-1)+" "+y(0)+"H"+x(0)+"Z"}
                fill={colors[j]} fillOpacity=".11"/>}
              <path d={line} fill="none" stroke={colors[j]} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
            </g>;
          })}
          <path d={"M"+x(index)+" 2v132"} stroke="#7186ae" strokeDasharray="3 4" vectorEffect="non-scaling-stroke"/>
        </svg>
        {curves.map(({name, values, style}, j) => style !== "bar" && values[index] != null &&
          <span className="metric-dot" key={name} style={{background: colors[j], left:x(index)/5.6+"%",top:y(values[index]!)/1.36+"%"}} />)}
      </div>
      <div className="metric-scale" aria-hidden="true">
        {ticks.map(v => <span key={v} style={{top:y(v)/1.36+"%"}}>{label(v)}</span>)}
      </div>
    </div>
    <div className="metric-position">
      <span>{stamp(index)}</span><span>{meta}</span>
    </div>
    <p>{model.note}</p>
  </section>;
}

function Sheet({ bars, live }: { bars: Bar[]; live: boolean }) {
  const fields = live ? ["北京时间", "timestamp", "open", "high", "low", "close", "volume"] :
    ["day", "open", "close", "high", "low", "volume"];
  return <section className="metric-sheet">
    <p>{live ? "market" : "demo"}.xlsx · {bars.length} 行 × {fields.length} 列</p>
    <div className="studio-results" tabIndex={0} role="region" aria-label="工作簿预览">
      <table>
        <thead><tr>{fields.map(key => <th key={key}>{key}</th>)}</tr></thead>
        <tbody>{bars.map((b, i) => <tr key={i}>
          {fields.map(key => <td key={key}>{key === "day" ? i + 1 :
            key === "北京时间" ? displayTime(b.timestamp) : b[key as keyof Bar]}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p>载入并运行 Python 后可下载 Excel 文件。</p>
  </section>;
}

type TemplatePreviewProps = {
  bars: Bar[];
  id: string;
  title: string;
  days?: number;
  live?: boolean;
  initialRaw?: boolean;
  action?: React.ReactNode;
};

export function TemplatePreview({bars, id, title, days, live, initialRaw, action}: TemplatePreviewProps) {
  const [raw, setRaw] = useState(Boolean(initialRaw));
  const model = calculatePreview(id, bars, days);
  return <div className="template-metrics" data-preview={id}>
    <div className="studio-row">
      <div className="studio-switch" role="group" aria-label="预览方式">
        <button type="button" aria-pressed={!raw} onClick={() => setRaw(false)}>{id === "export" ? "表格预览" : "计算结果"}</button>
        <button type="button" aria-pressed={raw} onClick={() => setRaw(true)}>原始 K 线</button>
      </div>
      {action}
    </div>
    {raw ? <PriceBars bars={bars}/> : id === "export" ? <Sheet bars={bars} live={Boolean(live)}/> :
      model ? <MetricChart model={model} name={title} bars={bars}/> :
      <p className="studio-empty">缺少可用样本，请检查行情字段或增加查询数量。</p>}
  </div>;
}
