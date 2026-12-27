import { DailyReviewLink } from "./DailyReviewLink";
import { useState } from "react";
import { ArrowRight, Bot, Braces, LayoutGrid, Play, SlidersHorizontal } from "lucide-react";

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
  {id:"api", icon:Braces, label:"查询行情", detail:"预览 K 线与快照", color:"text-sky-300"},
  {id:"research", icon:LayoutGrid, label:"研究工具", detail:"迁移 · 指标 · 导出", color:"text-teal-300"},
  {id:"ai", icon:Bot, label:"AI 工具", detail:"MCP 与 Skills", color:"text-violet-300"},
];

export function Launchpad({open}: {open:(id:string)=>void}) {
  const [windowSize, setWindowSize] = useState(20);
  const [ran, setRan] = useState(false);
  const points = (n:number) => sample.slice(n-1).map(b =>
    ((b.day-1)*15+8)+","+(142-(mean(n,b.day)-22)*19)).join(" ");
  const gap = mean(5,30)-mean(windowSize,30);
  return <section className="lab-hero overflow-hidden rounded-2xl border border-slate-700/70">
    <div className="grid items-center gap-5 px-5 py-6 md:grid-cols-2 md:px-9 md:py-8">
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-xs font-medium text-teal-300">
          <span className="size-2 rounded-full bg-teal-300"/>入门实验 · 30 根模拟日线 · 免 Key
        </div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">用双均线看懂价格趋势</h1>
        <p className="text-sm leading-6 text-slate-300" aria-live="polite">
          {ran ? `第 30 日，5 日均线${gap>=0?"高于":"低于"}${windowSize} 日均线 ${Math.abs(gap).toFixed(2)}。切换周期，对比曲线变化。` : "运行示例，看看短期均价和长期均价如何随价格变化。"}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button className="lab-primary" onClick={()=>ran?open(windowSize===10?"real:average10":"real:average"):setRan(true)}>
            {ran ? <>换成真实行情 <ArrowRight size={16}/></> : <><Play size={16}/>运行示例</>}
          </button>
          <button className="lab-secondary" onClick={()=>open(windowSize===10?"average10":"average")}>查看 Python</button>
        </div>
      </div>
      <div className="min-w-0 rounded-xl border border-slate-700/50 bg-[#080f20]/80 p-4">
        <div className="flex items-center justify-between gap-1 text-xs">
          <span className="font-medium text-blue-200">模拟收盘价</span>
          <div className="flex gap-1" aria-label="长均线周期">
            {[10,20].map(n=><button key={n} aria-pressed={windowSize===n} onClick={()=>{setWindowSize(n);setRan(true)}} className="rounded-md px-3 py-2 text-slate-400 aria-pressed:bg-blue-400/15 aria-pressed:text-blue-200">{n} 日</button>)}
          </div>
        </div>
        <svg viewBox="0 0 452 158" role="img" aria-label="30 日模拟收盘价与移动平均线" className="w-full">
          <defs><linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#528bff" stopOpacity=".34"/><stop offset="1" stopColor="#528bff" stopOpacity="0"/></linearGradient></defs>
          {[25,65,105,145].map(y=><path key={y} d={'M8 '+y+'h435'} stroke="#20314c" strokeDasharray="4 5"/>)}
          <polygon points={'8,153 '+points(1)+' 443,153'} fill="url(#priceFill)"/>
          {[1,...(ran?[5,windowSize]:[])].map((n,i)=><polyline key={n} points={points(n)} stroke={["#77a4ff","#4ddbc4","#ffbd70"][i]} strokeWidth="2.5" strokeLinejoin="round" fill="none"/>)}
        </svg>
        <div className="flex justify-between text-xs tabular-nums">
          {ran ? <><span className="text-teal-300">MA5　{mean(5,30).toFixed(2)}</span><span className="text-orange-300">MA{windowSize}　{mean(windowSize,30).toFixed(2)}</span></> : <><span className="text-slate-400">第 1 日</span><span className="text-slate-400">第 30 日</span></>}
        </div>
      </div>
    </div>
    <div className="grid grid-cols-2 gap-px border-t border-slate-800 bg-slate-800 md:grid-cols-4">
      {[{id:"average",icon:SlidersHorizontal,label:"策略练习",detail:"6 个 Python 模板",color:"text-blue-300"}, ...entries].map(({id,icon:Icon,label,detail,color})=>
        <button key={id} onClick={()=>open(id)} className="flex items-center gap-3 bg-[#0f192c] p-4 text-left transition-colors hover:bg-slate-800 sm:px-6">
          <Icon size={21} className={color+" shrink-0"}/><span className="min-w-0"><span className="block text-sm font-semibold">{label}</span><span className="mt-1 block text-xs text-slate-400">{detail}</span></span>
        </button>)}
    </div>
    <DailyReviewLink/>
  </section>
}
