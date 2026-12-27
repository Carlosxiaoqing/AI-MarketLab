import { useState } from "react";

const beijing = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function displayTime(timestamp: unknown) {
  if (timestamp == null || String(timestamp).trim() === "") return "—";
  const date = new Date(Number(timestamp));
  return Number.isFinite(date.valueOf()) ? beijing.format(date) : "—";
}

type Bar = { timestamp: number; open: number; high: number; low: number; close: number };

export function PriceBars({ bars }: { bars: Bar[] }) {
  const [selected, select] = useState<number | null>(null);
  const series = bars.filter(b => [b.timestamp,b.open,b.high,b.low,b.close].every(Number.isFinite))
    .sort((a,b) => a.timestamp - b.timestamp);
  const n = series.length;
  if (!n) return <p className="text-xs text-[#556379]">暂无可绘制的 K 线</p>;
  const index = Math.min(selected ?? n-1, n-1);
  const bar = series[index];
  const top = Math.max(...series.map(b => b.high));
  const bottom = Math.min(...series.map(b => b.low));
  const span = top-bottom || Math.max(0.04, Math.abs(top)*0.02);
  const max = (top+bottom+span)/2;
  const decimals = Math.min(8, Math.max(2, Math.ceil(-Math.log10(span/4)),
    ...series.flatMap(b => [b.open,b.high,b.low,b.close].map(v => String(v).split(".")[1]?.length || 0))));
  const price = (v:number) => v.toFixed(decimals);
  const y = (v:number) => 100*(max-v)/span;
  const width = 1000/n;
  const stamps = series.map(b => displayTime(b.timestamp));
  const intraday = stamps[0].slice(0,10) === stamps[n-1].slice(0,10);
  function point(event:React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    select(Math.max(0,Math.min(n-1,Math.floor(n*(event.clientX-rect.left)/rect.width))));
  }
  return <section className="my-3 rounded-xl bg-white border border-[#e1e5eb] p-4 text-xs tabular-nums">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <strong className="text-[#255ad4]">{stamps[index]}</strong>
      <span className="text-[#556379]">{index+1} / {n}</span>
    </div>
    <div className="my-2 flex flex-wrap gap-x-3 gap-y-1 text-[#425067]">
      <span>开 {price(bar.open)}</span><span>高 {price(bar.high)}</span>
      <span>低 {price(bar.low)}</span><strong className={bar.close>=bar.open?"text-[#c93840]":"text-[#05754a]"}>收 {price(bar.close)}</strong>
    </div>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 pt-2">
      <div className="relative h-36 cursor-crosshair focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#255ad4] touch-pan-y select-none sm:h-52"
        role="slider" tabIndex={0} aria-label="选择 K 线" aria-valuemin={1} aria-valuemax={n} aria-valuenow={index+1}
        aria-valuetext={stamps[index]+" 收盘 "+price(bar.close)}
        onPointerDown={point} onPointerMove={point}
        onKeyDown={e=>{
          const target:Record<string,number>={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:n-1};
          if(Object.hasOwn(target,e.key)){e.preventDefault();select(Math.max(0,Math.min(n-1,target[e.key])))}
        }}>
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          {[0,25,50,75,100].map(i=><path key={i} d={`M0 ${i}h1000`} vectorEffect="non-scaling-stroke" stroke="#e3e8ef"/>)}
          <path d={`M${(index+.5)*width} 0v100M0 ${y(bar.close)}h1000`} stroke="#5874a9" strokeDasharray="3 4" vectorEffect="non-scaling-stroke"/>
          {series.map((b,i)=><g key={i} transform={`translate(${(i+.5)*width} 0)`} stroke={b.close>=b.open?"#d64049":"#0b8c59"}>
            <path vectorEffect="non-scaling-stroke" d={`M0 ${y(b.high)}V${y(b.low)}`}/>
            <path strokeWidth={Math.min(32,width*.62)} d={`M0 ${y(b.open)}V${b.close===b.open?y(b.open)+0.7:y(b.close)}`}/>
          </g>)}
        </svg>
      </div>
      <div className="-my-2 flex flex-col justify-between text-right leading-4 text-[#556379]">
        {[0,1,2,3,4].map(i=><span key={i}>{price(max-i*span/4)}</span>)}
      </div>
      <div className="mt-2 flex justify-between text-[#556379]">
        {(n===1?[0]:[0,n-1]).map(i=><span key={i}>{intraday?stamps[i].slice(11):stamps[i].slice(0,10)}</span>)}
      </div>
    </div>
  </section>
}
