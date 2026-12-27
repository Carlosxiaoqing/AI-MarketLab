import { useRef } from "react";
import { ArrowUpRight, BookOpen, KeyRound, LayoutGrid, Search } from "lucide-react";
import { signupUrl, trackLab } from "../services/labEvents";
import type { Workspace } from "../utils/workspaceRoute";

interface HeaderProps {
  onStudio: () => void;
  hasCustomKey: boolean;
  activeWorkspace: Workspace;
  onSelectWorkspace: (workspace: Workspace) => void;
  onOpenKeyModal: () => void;
  onOpenQuickStart: () => void;
  onFind: () => void;
}

const nav: [Workspace, string][] = [
  ["strategy", "策略练习"], ["python", "AI + Python"], ["market", "行情数据"], ["tools", "小工具"],
];

export function Header({ onStudio, activeWorkspace, onSelectWorkspace, hasCustomKey,
  onOpenKeyModal, onOpenQuickStart, onFind }: HeaderProps) {
  const menu = useRef<HTMLElement>(null);
  return <header className="site-head">
    <div className="shell mast">
      <a className="wordmark" href="/" onClick={e=>{
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onSelectWorkspace("strategy");
      }}>
        <img src="/mark.svg" width="30" height="30" alt=""/>量研台
      </a>
      <nav ref={menu} aria-label="主要功能" onKeyDown={e=>{
        if (!["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) return;
        const items = Array.from(menu.current!.querySelectorAll("button"));
        const i = items.indexOf(e.target as HTMLButtonElement);
        const index = e.key === "Home" ? 0 : e.key === "End" ? items.length-1
          : (i + (e.key === "ArrowLeft" ? -1 : 1) + items.length) % items.length;
        e.preventDefault(); items[index]?.focus();
      }}>
        {nav.map(([key,label])=><button key={key} aria-pressed={activeWorkspace===key}
          onClick={()=>onSelectWorkspace(key)}>{label}</button>)}
        <button onClick={onStudio} aria-haspopup="dialog"><LayoutGrid size={15}/>模板中心</button>
      </nav>
      <div className="utilities">
        {activeWorkspace!=="strategy" && <button aria-label="搜索工具与策略" onClick={onFind} title="搜索工具与策略"><Search size={18}/></button>}
        <button aria-label="新手指南" className="guide" onClick={onOpenQuickStart} title="打开新手快速上手指南">
          <BookOpen size={17}/><span>新手指南</span>
        </button>
        <button onClick={onOpenKeyModal} className={"key-control"+(hasCustomKey?" ready":"")}
          title="配置 QuantDash 行情 API Key" aria-label={hasCustomKey?"Key 已设置":"设置行情 Key"}>
          <KeyRound size={15}/><span>{hasCustomKey?"Key 已设置":"设置行情 Key"}</span>
        </button>
        <a href={signupUrl("home")} onClick={()=>trackLab("signup","home")} target="_blank" rel="noreferrer" className="get-key">
          <span>获取<span className="wide-label">免费</span> Key</span><ArrowUpRight size={15}/>
        </a>
      </div>
    </div>
  </header>
}
