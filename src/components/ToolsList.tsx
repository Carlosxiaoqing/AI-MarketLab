import React from 'react';
import { ArrowRight } from 'lucide-react';

interface ToolsListProps {
  onOpenUnusual: () => void;
}

export const ToolsList: React.FC<ToolsListProps> = ({ onOpenUnusual }) => {
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-5 sm:p-6">
        <h1 className="text-xl font-bold text-white">小工具</h1>
        <p className="mt-2 text-sm text-slate-400">官方练习/复盘工具，计算在本地，行情走你的 Key。</p>
      </section>

      <section aria-labelledby="official-tools-heading" className="space-y-3">
        <h2 id="official-tools-heading" className="text-sm font-semibold text-slate-300">官方</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <article className="rounded-2xl border border-slate-800 bg-[#0F172A]/80 p-5 flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-white">异动空间</h3>
                <p className="mt-0.5 text-xs text-slate-400">异动检测</p>
              </div>
              <span className="rounded-md border border-blue-500/30 bg-blue-950/40 px-1.5 py-0.5 text-[10px] text-blue-300">官方</span>
            </div>
            <p className="mt-3 text-sm text-slate-300">查一只沪深北 A 股距离 3 日 / 10 日 / 30 日规则线还有多远。</p>
            <button
              type="button"
              onClick={onOpenUnusual}
              className="mt-4 inline-flex items-center justify-center gap-1.5 self-start rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-500"
            >
              打开
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </article>
        </div>
      </section>

      <section aria-labelledby="my-tools-heading" className="space-y-3">
        <h2 id="my-tools-heading" className="text-sm font-semibold text-slate-300">我的</h2>
        <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0F172A]/40 px-5 py-8">
          <h3 className="text-sm font-semibold text-white">还没有自己的小工具</h3>
          <p className="mt-2 text-sm text-slate-400">
            以后可在这里加入，并与官方工具分开。现在只需知道位置，不必寻找创建按钮。以后在本页导入或创建的工具只在你自己的浏览器本地出现，不上传、不进入官方区。
          </p>
        </div>
      </section>
    </div>
  );
};
