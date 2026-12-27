import { useState, type CSSProperties } from "react";
import { Activity, ArrowRight, Bot, CandlestickChart, ChartNoAxesCombined, Check, ChevronRight,
  Code2, LayoutGrid, Play, Search, SlidersHorizontal } from "lucide-react";
import { DailyReviewLink } from "./DailyReviewLink";

export const sample = Array.from({ length: 30 }, (_, i) => {
  const open = +(23 + i * 0.16 + Math.sin(i * 0.57)).toFixed(2);
  const close = +(open + Math.cos(i * 0.9) * 0.55).toFixed(2);
  return {
    day: i + 1, open, close,
    high: +(Math.max(open, close) + 0.24).toFixed(2),
    low: +(Math.min(open, close) - 0.24).toFixed(2),
    volume: 10000 + i * 40 + (i % 7) * 550,
  };
});

function mean(n: number, end: number) {
  return sample.slice(end - n, end).reduce((sum, b) => sum + b.close, 0) / n;
}


const entries = [
  {id:"average",icon:SlidersHorizontal,label:"策略模板",detail:"6 个 Python 模板"},
  {id:"api",icon:Activity,label:"查询行情",detail:"K 线与快照"},
  {id:"research",icon:LayoutGrid,label:"研究工具",detail:"迁移、指标与导出"},
  {id:"ai",icon:Bot,label:"AI 工具",detail:"MCP 与 Skills"},
];

const last = sample.length - 1;
const x = (i:number) => 12 + i * 676 / last;
const y = (value:number) => 10 + (29 - value) * 24;
const path = (n:number) => sample.slice(n-1).map((_,i) =>
  (i ? "L" : "M") + x(i+n-1) + " " + y(mean(n,i+n))).join(" ");
const price = path(1);
const ma5 = path(5);
const volumes = Math.max(...sample.map(b=>b.volume));
const fmt = (n:number,i:number) => i<n-1 ? "—" : mean(n,i+1).toFixed(2);

export function Launchpad({open,onFind}: {open:(id:string)=>void;onFind:()=>void}) {
  const [windowSize, setWindowSize] = useState(20);
  const [ran, setRan] = useState(false);
  const [candles, setCandles] = useState(false);
  const [cursor, setCursor] = useState<number|null>(null);
  const i = cursor ?? last, row = sample[i];
  const gap = mean(5,last+1)-mean(windowSize,last+1);
  const inspect = (el:HTMLElement, clientX:number) => {
    const box=el.getBoundingClientRect();
    setCursor(Math.max(0,Math.min(last,Math.round(((clientX-box.left)/box.width*700-12)*last/676))));
  };
  return <>
    <div className="workspace-title">
      <h1>策略练习</h1>
      <button className="launch-search" aria-label="搜索策略、工具或模板" aria-haspopup="dialog" onClick={onFind}>
        <Search size={16}/><span>搜索策略、工具或模板</span><kbd>{/Mac/.test(navigator.platform)?"⌘":"Ctrl"} K</kbd>
      </button>
    </div>
    <div className="launch-grid">
      <section className="experiment surface" aria-labelledby="dual-heading">
        <div className="exp-top">
          <div className="exp-heading"><h2 id="dual-heading">双均线实验</h2><span>模拟数据</span></div>
          <div className="view-switch">
            <div className="periods" role="group" aria-label="长均线周期">
              {[10,20].map(n=><button key={n} aria-pressed={windowSize===n} onClick={()=>{setWindowSize(n);setRan(true)}}>{n} 日</button>)}
            </div>
            <button type="button" aria-pressed={candles} aria-label="K 线图" title={candles?"切换到折线图":"切换到 K 线图"} onClick={()=>setCandles(!candles)}>
              {candles?<ChartNoAxesCombined size={17}/>:<CandlestickChart size={17}/>}
            </button>
          </div>
        </div>
        <div className="legend">
          <span>收盘价 <b>{row.close.toFixed(2)}</b></span>
          <span>MA5 <b>{fmt(5,i)}</b></span>
          <span>MA{windowSize} <b>{fmt(windowSize,i)}</b></span>
          <small>30 根模拟日线 · 免 Key</small>
        </div>
        <div className="demo-plot" style={{"--cursor":x(i)/7+"%", "--level":y(row.close)/2.1+"%"} as CSSProperties}>
          {[29,27,25,23].map(v=><div className="guide-line" key={v} style={{top:y(v)/2.1+"%"}}><span>{v.toFixed(2)}</span></div>)}
          <div className="plot-hit" role="slider" tabIndex={0} aria-label="逐日查看模拟行情" aria-valuemin={1} aria-valuemax={30} aria-valuenow={row.day}
            aria-valuetext={`第 ${row.day} 日，收盘 ${row.close}，MA5 ${fmt(5,i)}，MA${windowSize} ${fmt(windowSize,i)}，成交量 ${row.volume}`}
            onPointerDown={e=>inspect(e.currentTarget,e.clientX)} onPointerMove={e=>inspect(e.currentTarget,e.clientX)}
            onPointerLeave={e=>{if(e.pointerType==="mouse")setCursor(null)}} onBlur={()=>setCursor(null)}
            onKeyDown={e=>{
              const positions: Record<string,number|null>={ArrowLeft:Math.max(0,i-1),ArrowRight:Math.min(last,i+1),Home:0,End:last,Escape:null};
              if(Object.hasOwn(positions,e.key)){ e.preventDefault(); setCursor(positions[e.key]); }
            }}>
            <svg viewBox="0 0 700 210" role="img" aria-label="30 日模拟收盘价与移动平均线，下方为成交量" preserveAspectRatio="none">
              <defs><linearGradient id="priceFill" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="var(--close)" stopOpacity=".15"/><stop offset="1" stopColor="var(--close)" stopOpacity=".005"/>
              </linearGradient></defs>
              {!candles && <path d={price+" L688 172 H12Z"} fill="url(#priceFill)"/>}
              {sample.map((b,index)=>{
                const h=30*b.volume/volumes;
                const color=b.close>b.open?"#ce5250":"#0a8973";
                return <g key={b.day}>
                  <rect fill={candles?color:"#b1c3e6"} opacity={cursor===index?1:.52} x={x(index)-6} y={209-h} width={12} height={h} rx={1.4}/>
                  {candles && <>
                    <path d={`M${x(index)} ${y(b.high)} V${y(b.low)}`} stroke={color} strokeWidth={1.4}/>
                    <rect fill={color} x={x(index)-6} y={y(Math.max(b.open,b.close))} width="12" height={Math.max(1.7,Math.abs(y(b.open)-y(b.close)))}/>
                  </>}
                </g>
              })}
              <g strokeLinecap="round" strokeLinejoin="round" fill="none">
                {!candles && <path d={price} stroke="var(--close)" strokeWidth="2.6" vectorEffect="non-scaling-stroke"/>}
                <path d={ma5} stroke="var(--ma-short)" strokeWidth="1.85" vectorEffect="non-scaling-stroke"/>
                <path d={path(windowSize)} stroke="var(--ma-long)" strokeWidth="1.85" vectorEffect="non-scaling-stroke"/>
              </g>
            </svg>
            {ran && cursor===null && <span className="ma-gap" aria-hidden="true"
              style={{top:y(Math.max(mean(5,last+1),mean(windowSize,last+1)))/2.1+"%",height:Math.abs(gap)*24/2.1+"%"}}/>}
            {cursor!==null && <><span className="crosshair"/><div className={"reading"+(i>14?" left":"")}>
              <b>第 {row.day} 日</b><span>开 {row.open.toFixed(2)}　收 {row.close.toFixed(2)}</span>
              <span>高 {row.high.toFixed(2)}　低 {row.low.toFixed(2)}</span><span>成交量 {row.volume.toLocaleString()}</span></div></>}
            {!candles && <span className="plot-dot"/>}
          </div>
          <div className="tick-row" aria-hidden="true">{[1,5,10,15,20,25,30].map(n=>
            <span key={n} style={{left:x(n-1)/7+"%"}}>{n===1?"第 1 日":n}</span>)}</div>
        </div>
        <div className="run-strip">
          <p aria-live="polite">{ran?<><Check size={16}/>第 30 日，MA5 {gap>=0?"高于":"低于"} MA{windowSize} 约 {Math.abs(gap).toFixed(2)}</>:"运行示例，比较 5 日均线与长均线。"}</p>
          <div>
            <button className="lab-secondary" onClick={()=>open(windowSize===10?"average10":"average")}><Code2 size={16}/>查看 Python</button>
            <button className="lab-primary" onClick={()=>ran?open(windowSize===10?"real:average10":"real:average"):setRan(true)}>
              {ran?<>换成真实行情 <ArrowRight size={15}/></>:<><Play size={14} fill="currentColor"/>运行示例</>}
            </button>
          </div>
        </div>
      </section>
      <aside className="launch-side">
        <DailyReviewLink subscription/>
        <section className="shortcuts surface"><h2>常用工具</h2>
          {entries.map(({id,icon:Icon,label,detail})=><button key={id} aria-haspopup="dialog" onClick={()=>open(id)}>
            <i><Icon size={17}/></i><span>{label}</span><small>{detail}</small><ChevronRight size={15}/>
          </button>)}
        </section>
      </aside>
    </div>
  </>
}
