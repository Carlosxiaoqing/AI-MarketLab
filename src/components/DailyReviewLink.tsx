import { ArrowUpRight, Clock3 } from "lucide-react";
import { labSource } from "../services/labEvents";

export function reviewLink() {
  const source = labSource();
  return "/review/" + (source === "direct" ? "" : "?utm_source=" + source);
}

export function DailyReviewLink({ subscription = false }: { subscription?: boolean }) {
  const url = reviewLink();
  return <div className="daily-card surface">
    <div>
      <strong>A 股每日复盘</strong>
      <p>完整模拟报告 · 无需注册或 Key</p>
      <div className="daily-actions">
        <a className="daily-read" href={url} target="_blank" rel="noreferrer">
          <span>查看报告 <ArrowUpRight size={15}/></span>
        </a>
        {subscription && <a className="daily-subscribe" href={url+"#subscribe"} target="_blank" rel="noreferrer">
          <span><Clock3 size={15}/> 定时推送</span>
        </a>}
      </div>
    </div>
  </div>;
}
