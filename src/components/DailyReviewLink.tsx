import { ArrowUpRight, BookOpenText } from "lucide-react";
import { labSource } from "../services/labEvents";

export function DailyReviewLink() {
  const source = labSource();
  const href = "/review/" + (source === "direct" ? "" : "?utm_source=" + source);
  return <a href={href} target="_blank" rel="noreferrer"
    className="flex items-center gap-3 border-t border-teal-400/20 bg-teal-400/[.06] px-4 py-4 transition-colors hover:bg-teal-400/15 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-200 sm:px-6">
    <BookOpenText className="shrink-0 text-teal-300" size={22}/>
    <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-sm font-semibold text-slate-100">A 股每日复盘</span>
      <span className="text-xs text-slate-300">完整模拟报告 · 无需注册或 Key</span>
    </div>
    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-teal-200">查看报告 <ArrowUpRight size={16}/></span>
  </a>;
}
