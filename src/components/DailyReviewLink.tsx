import { ArrowUpRight } from "lucide-react";
import { labSource } from "../services/labEvents";

export function reviewLink() {
  const source = labSource();
  return "/review/" + (source === "direct" ? "" : "?utm_source=" + source);
}

export function DailyReviewLink() {
  return <a href={reviewLink()} target="_blank" rel="noreferrer" className="daily-card surface">
    <div>
      <strong>A 股每日复盘</strong>
      <p>完整模拟报告 · 无需注册或 Key</p>
      <span>查看报告 <ArrowUpRight size={15}/></span>
    </div>
  </a>;
}
