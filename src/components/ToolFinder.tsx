import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronRight, Search, X } from 'lucide-react';
import { STRATEGY_TEMPLATES } from '../data/strategyTemplates';
import { reviewLink } from "./DailyReviewLink";

type Item = { label:string; section:string; target:string; keywords?:string; external?:string };
export const sdkUrl="https://docs.quantdash.net/zh-Hans/sdk/python-quickstart";
const inventory: Item[] = [
  {label:"A 股每日复盘",section:"报告",target:"review",keywords:"收盘 报告 推送 微信 飞书 日报 market-report"},
  {label:"行情查询",section:"API 调试",target:"api",keywords:"接口 K 线 快照 quote"},
  {label:"AI + Python",section:"工作台",target:"route:python",keywords:"代码 脚本 运行 编辑器"},
  {label:"行情数据",section:"工作台",target:"route:market",keywords:"查询 股票 K线 自选"},
  {label:"AI 工具",section:"安装",target:"ai",keywords:"Skills MCP Claude Codex VS Code"},
  {label:"异动空间",section:"小工具",target:"unusual",keywords:"偏离值 监管"},
  ...[["migration","AKShare 迁移"],["screener","股票筛选"],["download","数据导出"],
    ["access","权限与额度"],["indicators","技术指标"],["cases","策略案例"]].map(([key,label])=>({label,section:"研究工具",target:"research:"+key})),
  ...[["average","双均线"],["drawdown","回撤分析"],["returns","收益分布"],["volume","成交量观察"],
    ["strategy","策略练习"],["export","导出表格"]].map(([target,label])=>({label,target,section:"Python 模板"})),
  ...STRATEGY_TEMPLATES.map(t=>({label:t.title,section:"策略回测",target:"strategy:"+t.id,keywords:t.badge+" "+t.tagline})),
  {label:"设置行情 Key",section:"设置",target:"key",keywords:"密钥 账户"},
  {label:"新手指南",section:"帮助",target:"guide"},
  {label:"Python SDK 快速入门",section:"文档",target:"sdk",external:sdkUrl}
];

export function ToolFinder({onOpen,close}:{onOpen:(id:string)=>void;close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query,filter] = useState("");
  const [index,select] = useState(0);
  const items = inventory.filter(x=>[x.label,x.section,x.keywords].join(" ").toLowerCase().includes(query.toLowerCase().trim()));
  useLayoutEffect(()=>{
    const el = dialog.current!;
    const opener = document.activeElement;
    el.showModal();
    el.querySelector('input')?.focus();
    return ()=>{
      el.close();
      if(opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll:true});
    };
  },[]);
  useEffect(()=>{ dialog.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:"nearest"}); },[index,query]);
  function choose(item:Item) {
    dialog.current?.close();
    close();
    if(!item.external && item.target!=="review") onOpen(item.target);
  }
  return <dialog ref={dialog} className="finder" aria-label="搜索策略与工具" onCancel={e=>{e.preventDefault(); close()}}
    onClick={e=>{if(e.target===e.currentTarget) close()}}>
    <div className="finder-search"><Search size={19}/>
      <input role="combobox" aria-expanded="true" aria-controls="tool-matches" aria-autocomplete="list"
        aria-activedescendant={items.length?"choice-"+index:undefined}
        aria-label="搜索策略与工具" value={query} placeholder="搜索策略、工具或模板" autoComplete="off"
        onChange={e=>{filter(e.target.value); select(0)}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||!items.length) return;
          if (["ArrowUp","ArrowDown"].includes(e.key)) {
            e.preventDefault();
            select((index+(e.key==="ArrowUp"?-1:1)+items.length)%items.length);
          } else if(e.key==="Enter") {
            e.preventDefault();
            dialog.current?.querySelector<HTMLElement>('[aria-selected=true]')?.click();
          }
        }}/>
      <button onClick={close} aria-label="关闭搜索"><X size={19}/></button>
    </div>
    <div role="listbox" id="tool-matches" aria-label="匹配结果">
      {items.map((item,i)=>{
        const to=item.target==="review"?reviewLink():item.external;
        const props={id:"choice-"+i,role:"option",tabIndex:-1,"aria-selected":index===i,
          onMouseMove:()=>select(i), onClick:()=>choose(item)};
        const body=<><span>{item.label}</span><small>{item.section}</small>{to?<ArrowUpRight size={15}/>:<ChevronRight size={15}/>}</>;
        return to?<a key={item.target} href={to} target="_blank" rel="noreferrer" {...props}>{body}</a>:
          <button key={item.target} {...props}>{body}</button>;
      })}
      {!items.length && <p role="status">没有匹配结果，试试「回测」或「均线」。</p>}
    </div>
    <div className="finder-keys">↑ ↓ 选择　 Enter 打开　 Esc 关闭</div>
  </dialog>
}
