import { signupUrl, trackLab } from '../services/labEvents';
import React from 'react';
import { KeyRound, ExternalLink, BookOpen } from 'lucide-react';
import type { Workspace } from '../utils/workspaceRoute';

interface HeaderProps {
  onStudio: () => void;
  hasCustomKey: boolean;
  activeWorkspace: Workspace;
  onSelectWorkspace: (workspace: Workspace) => void;
  onOpenKeyModal: () => void;
  onOpenQuickStart: () => void;
}

const NAV_ITEMS: Array<[Workspace, string]> = [
  ['strategy', '策略练习'],
  ['python', 'AI + Python'],
  ['market', '行情数据'],
  ['tools', '小工具'],
];

export const Header: React.FC<HeaderProps> = ({
  onStudio, hasCustomKey,
  activeWorkspace,
  onSelectWorkspace,
  onOpenKeyModal,
  onOpenQuickStart,
}) => {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 sm:px-5 py-2.5 border-b border-slate-800/80 bg-[#0E131F]/90 backdrop-blur-md sticky top-0 z-40">
      {/* Zone 1: Single text element wordmark */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white font-bold text-sm shadow-md shadow-blue-500/20">
          量
        </div>
        <a href="/" className="text-base font-bold tracking-tight text-white whitespace-nowrap hover:text-blue-400 transition-colors flex items-center gap-2">
          <span>量研台</span>
          <span className="hidden 2xl:inline text-xs font-normal text-slate-400 px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700/50">
            行情练习 · 策略回测 · Python
          </span>
        </a>
      </div>

      {/* Navigation to available features on desktop and mobile. */}
      <nav aria-label="主要功能" className="order-last flex w-full items-center justify-between gap-1 sm:gap-4 text-xs sm:text-sm font-medium lg:order-none lg:w-auto">
        {NAV_ITEMS.map(([workspace, label]) => (
          <button
            key={workspace}
            type="button"
            aria-pressed={activeWorkspace === workspace}
            onClick={() => onSelectWorkspace(workspace)}
            className={`whitespace-nowrap transition-colors ${activeWorkspace === workspace ? 'text-blue-300' : 'text-slate-300 hover:text-blue-400'}`}
          >
            {label}
          </button>
        ))}
      <button onClick={onStudio} className="rounded-lg bg-blue-500/15 text-blue-300 whitespace-nowrap px-1.5 sm:px-3 py-2 hover:bg-blue-500/25">模板中心</button></nav>

      {/* Zone 3: 1 primary action */}
      <div className="ml-auto max-w-full flex flex-wrap items-center justify-start lg:justify-end gap-2">
        <button
          type="button"
          onClick={onOpenQuickStart}
          title="打开新手快速上手指南"
          className="hidden sm:flex px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors items-center gap-1.5 whitespace-nowrap"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>新手指南</span>
        </button>
        {<button
          onClick={onOpenKeyModal}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-all flex items-center gap-1.5 whitespace-nowrap ${
            hasCustomKey
              ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-400 hover:bg-emerald-900/40'
              : 'bg-slate-800/80 border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800'
          }`}
          title="配置 QuantDash 行情 API Key"
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>{hasCustomKey ? 'Key 已设置' : '设置行情 Key'}</span>
        </button>}

        <a
          href={signupUrl("home")}
          onClick={() => trackLab("signup", "home")}
          target="_blank"
          rel="noreferrer"
          className="px-2 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 active:bg-blue-700 transition-colors whitespace-nowrap shadow-sm shadow-blue-500/30 flex items-center gap-1.5"
        >
          <span>获取<span className="hidden sm:inline">免费行情</span> Key</span>
          <ExternalLink className="w-3 h-3" />
        </a>

        <a
          href="https://docs.quantdash.net/zh-Hans/sdk/python-quickstart"
          target="_blank"
          rel="noreferrer"
          className="hidden xl:flex px-3 py-1.5 text-xs font-medium text-slate-300 bg-slate-800/80 border border-slate-700/80 rounded-lg hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap items-center gap-1.5"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Python SDK 快速入门</span>
        </a>
      </div>
    </header>
  );
};
