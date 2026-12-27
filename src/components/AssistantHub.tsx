import { DailyReviewLink } from "./DailyReviewLink";
import { trackLab } from "../services/labEvents";
import bundled from "../../deploy/skill-channels.json";
import { useEffect, useState } from "react";
import { ArrowUpRight, Copy } from "lucide-react";

const skills = [
  ["akshare-migration","迁移 AKShare","静态扫描 Python 项目中的 AKShare 调用，列出行号和候选接口，不执行项目，不修改文件。"],
  ["stock-quotes","行情快照","查询 600519.SH 的最新报价，标明交易时间、时区、币种和数据来源。"],
  ["market-report","A 股收盘复盘","用 market-report 复盘最近一个 A 股交易日，生成完整 HTML 和 Markdown，含分时、行业题材、消息原文、情绪和次日策略。"],
  ["screen-premarket-stocks","盘前筛选","按成交额筛选 A 股研究候选，逐只检查行情时间，标注过期数据。"],
  ["download-market-data","历史下载","下载 600519.SH 最近 30 根日线，检查缺行，导出到新 CSV 文件。"],
  ["stock-comparison","股票对比","比较两只股票最近 20 个共同交易日的涨跌幅，注明复权口径。"],
  ["stock-analysis","个股分析","分析 600519.SH 最近 30 个交易日的价格趋势和成交量变化。"],
  ["market-overview","市场概览","统计 A 股上涨、持平和下跌的数量，说明数据覆盖范围。"],
  ["minute-research","分钟研究","查看 600519.SH 早盘前 30 分钟的成交量，标记缺失分钟。"],
  ["etf-research","ETF 研究","比较两只 ETF 的近期回撤和波动率，先对齐交易日。"],
  ["data-quality","数据质检","检查我指定的行情表，报告重复时间、异常价格和缺行。"],
  ["build-stock-database","行情建库","先给出日线表的 SQLite 建库方案，等我确认后再写入。"],
];
const root = "https://github.com/quantdash-net/";
const install = {
  Codex: "codex plugin marketplace add https://github.com/quantdash-net/quantdash-skills.git\ncodex plugin add quantdash-skills@quantdash",
  "VS Code": "需要 uv 和个人 Key",
  "Claude Code": "claude plugin marketplace add https://github.com/quantdash-net/quantdash-skills.git\nclaude plugin install quantdash-skills@quantdash\nclaude plugin install quantdash-mcp@quantdash",
};
export function AssistantHub({copy}:{copy:(text:string)=>void}) {
  const [tool, select] = useState<keyof typeof install>("Codex");
  const [selected, set] = useState(2);
  const [channels, setChannels] = useState<Record<'tencent'|'clawhub',Record<string,string>>>(bundled);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/skill-channels', {signal:controller.signal, credentials:'omit'})
      .then(res => res.ok ? res.json() : null)
      .then(data => { if (data?.tencent && data?.clawhub) setChannels(data); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const [slug,title,task] = skills[selected];
  const link = "inline-flex items-center gap-1 text-sm text-sky-300 hover:underline py-2";
  return <section className="space-y-5">
    <div><h2 className="text-xl font-semibold">AI 量化工具</h2>
</div>
    <DailyReviewLink/>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="min-w-0 rounded-xl border border-slate-700/70 bg-slate-900 p-4">
        <h3 className="font-semibold">选择安装环境</h3>
        {tool==="Codex" && <p className="mt-2 text-sm text-teal-300">推荐通过 GitHub 插件市场安装</p>}
        <div className="my-3 flex flex-wrap gap-1">
          {(Object.keys(install) as (keyof typeof install)[]).map(k=><button key={k} aria-pressed={tool===k} className="rounded-lg px-2.5 py-2.5 text-sm text-slate-300 aria-pressed:bg-blue-500/20 aria-pressed:text-blue-200" onClick={()=>select(k)}>{k}</button>)}
        </div>
        {tool==="VS Code"? <><p className="mb-3 text-sm leading-6 text-slate-300">{install[tool]}</p>
          <a className="lab-primary" target="_blank" rel="noreferrer" href={root+"quantdash-mcp#在-vs-code-中安装"}>打开 MCP 安装页 <ArrowUpRight size={16}/></a></> :
          <><pre className="mb-3 whitespace-pre-wrap break-all rounded-xl bg-slate-950 p-3 text-xs leading-6 text-blue-200">{install[tool]}</pre>
          <button className="lab-secondary" onClick={()=>{ copy(install[tool]); trackLab("install","ai"); }}><Copy size={15}/>复制安装命令</button></>}
        {tool==="Codex" && <details className="mt-4 border-t border-slate-700 pt-3 text-sm leading-6 text-slate-300">
          <summary className="cursor-pointer text-sky-300">自动更新与版本检查</summary>
          <p className="mt-2">支持后台刷新的 Codex 会在启动后检查 GitHub 更新。新开会话使用新版。手动下载的 ZIP 需单独更新。</p>
          <p className="my-2">把检查提示词粘贴到本机 Codex。若仍是旧版，按提示刷新市场。</p>
          <button className="lab-secondary" onClick={()=>copy("仅检查 quantdash-skills@quantdash 版本。用 codex plugin list -m quantdash --json 读取 installed 内该插件的 version，和 https://api.github.com/repos/quantdash-net/quantdash-skills/releases/latest 的 tag_name 做语义版本比较。若本地落后，先重开 Codex 等待后台刷新，再核对。仍落后时提示依次执行 codex plugin marketplace upgrade quantdash 和 codex plugin add quantdash-skills@quantdash。网络不通或未安装时分别说明，不自动修改配置或安装，不输出私人路径。")}><Copy size={15}/>复制版本检查提示词</button>
          <a className={link+" ml-2"} target="_blank" rel="noreferrer" href={root+"quantdash-skills#更新与版本检查"}>更新指南 ↗</a>
        </details>}

      </div>
      <div className="min-w-0 rounded-xl border border-slate-700/70 bg-slate-900 p-4">
        <label className="font-semibold">选择研究任务
          <select className="mt-3 block w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm" value={selected} onChange={e=>set(Number(e.target.value))}>
            {skills.map(([key,label],i)=><option key={key} value={i}>{label}</option>)}
          </select>
        </label>
        <p className="my-4 text-sm leading-6 text-slate-200">{task}</p>
        <button className="lab-primary" onClick={()=>copy(task)}><Copy size={15}/>复制提示词</button>
        <div className="mt-3 flex flex-wrap gap-x-4">
          <a className={link} href={root+"quantdash-skills/tree/main/skills/"+slug} target="_blank" rel="noreferrer">{title}说明</a>
          {channels.tencent[slug] && <a className={link} href={"https://skillhub.cn/skills/user_4b50b63b/quantdash-"+slug} target="_blank" rel="noreferrer">腾讯 SkillHub ↗</a>}
          {channels.clawhub[slug] && <a className={link} href={"https://clawhub.ai/quantdash-net/quantdash-"+slug} target="_blank" rel="noreferrer">ClawHub ↗</a>}
        </div>
      </div>
    </div>
    <div className="flex flex-wrap gap-x-6">
      <a className={link} target="_blank" rel="noreferrer" href={root+"quantdash-skills/releases/latest"}>下载技能包 ↗</a>
      <a className={link} target="_blank" rel="noreferrer" href={root+"quantdash-mcp"}>MCP 配置文档 ↗</a>
      <a className={link} target="_blank" rel="noreferrer" href={root+"quantdash-akshare-adapter/blob/main/examples/akshare-scan.ipynb"}>免 Key 迁移示例 ↗</a>
    </div>
  </section>
}
