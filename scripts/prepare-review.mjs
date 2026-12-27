// Only the reviewed public Skill fixture belongs here. The downloads stay byte-for-byte original.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const path = 'public/review/';
const report = await readFile(path + 'sample.html.txt', 'utf8');
const markdown = await readFile(path + 'sample.md', 'utf8');
for (const source of [report, markdown]) {
  assert(source.includes('合成教学样例') && source.includes('虚构股票'), 'Expected the teaching fixture');
}
const scripts = [...report.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 1);
assert(!/<(?:iframe|form|object|embed|base)\b|\son\w+\s*=|<script\s/i.test(report));

const icons = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3.5 2',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15.5 15.5 21 21',
  list: 'M9 5h12M9 12h12M9 19h12M3 5h1m-1 7h1m-1 7h1',
  top: 'M4 20v-6h6v6zM4 10V4h6v6zM14 20v-6h6v6zM14 10V4h6v6z',
  trend: 'M3 19V4m0 15h18M6 14l4-5 4 3 6-7',
  news: 'M3 4h15v14a2 2 0 0 0 4 0V9h-4m2 11H5q-2 0-2-2zM7 8h7m-7 4h7m-7 4h4',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
};
const icon = name => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[name]}"/></svg>`;
const toolbar = `
<body id="top">
<a class="skip" href="#report">跳到复盘正文</a>
<header>
  <div class="review-bar">
    <div class="brand"><a href="/" class="back" aria-label="返回量研台首页"><img src="/mark.svg" width="32" height="32" alt="">量研台</a><span>每日复盘</span></div>
    <div class="review-actions">
      <a href="sample.html.txt" download="QuantDash-教学复盘.html" data-step="download" aria-label="下载 HTML">${icon('download')}HTML</a>
      <a href="sample.md" download="QuantDash-教学复盘.md" data-step="download" aria-label="下载 Markdown">${icon('download')}<span class="wide">Markdown</span><span class="short">MD</span></a>
      <button type="button" class="accent" data-schedule aria-haspopup="dialog" hidden>${icon('clock')}定时推送</button>
    </div>
  </div>
</header>`;
const next = `
<section id="continue" aria-labelledby="next-title">
  <h2 id="next-title">用真实行情做自己的复盘</h2>
  <p>在本机安装 QuantDash Skills，配置个人行情 Key，再把下面的任务交给 AI。真实取数会消耗个人额度，部分数据需要相应权限。</p>
  <p id="task">用 market-report 复盘最近一个已收盘的 A 股交易日。核对行情覆盖和消息来源，生成完整的 HTML 和 Markdown。缺少关键数据时保留草稿并说明原因。</p>
  <div class="review-actions">
    <button type="button" data-copy="task" hidden>复制任务</button>
    <a href="/?template=ai" class="accent" data-step="install">安装 Skill ↗</a>
    <a href="https://quantdash.net/auth/register/" target="_blank" rel="noreferrer" data-step="signup">获取个人 Key ↗</a>
    <button type="button" data-schedule aria-haspopup="dialog" hidden>定时推送</button>
  </div>
  <small role="status"></small>
  <p class="privacy">操作统计只含功能、操作和来源，支持 DNT 与 GPC。订阅凭据由服务端加密保存，搜索词、凭据和验证码均不进入统计。<button type="button" id="privacy" hidden>关闭本浏览器的操作统计</button></p>
</section>`;
const toc = report.match(/<aside>(.*?)<\/aside>/)[1];
const [primary, appendix] = toc.replace(/<b>.*?<\/b>/, '').split('<hr>');
const chapters = primary.replace(/<a href="#sec(\d+)">/g,
  '<a href="#sec$1"><span aria-hidden="true">0$1</span>').replace('<a href="#top">', `<a href="#top">${icon('top')}`);
const extras = appendix.replace(/^<a href="#lookup">.*?<\/a>/, '');
const searchLink = `<a class="find" href="#lookup">${icon('search')}查股与附录</a>`;
const makeOwn = `<a class="make-own" href="#continue">制作我的复盘 ${icon('arrow')}</a>`;
const sidebar = `<aside aria-label="报告目录"><b>报告目录</b>${chapters}<hr>${searchLink}
<details class="appendices"><summary>附录目录</summary>${extras}</details><hr>${makeOwn}</aside>`;
const mobile = `<nav aria-label="阅读导航">
  <a href="#top">${icon('top')}概览</a><a href="#sec1">${icon('trend')}走势</a>
  <a href="#sec5">${icon('news')}消息</a><a href="#lookup">${icon('search')}查股</a>
  <button type="button" id="contents" aria-haspopup="dialog" hidden>${icon('list')}目录</button>
</nav>
<dialog id="menu" aria-labelledby="menu-title"><div class="review-heading"><h2 id="menu-title">报告目录</h2>
<button type="button" aria-label="关闭目录" data-close autofocus>×</button></div>
${chapters}<hr>${searchLink}${extras}<hr>${makeOwn}</dialog>`;

// Derive the compact market breadth graphic from the existing sample, never from live data.
const breadth = report.match(/上涨 (\d+) 家，平盘 (\d+) 家，下跌 (\d+) 家/);
const [up, flat, down] = breadth.slice(1).map(Number);
const split = `<div class="breadth">
  <div class="breadth-labels"><span>上涨 <b>${up}</b> 家</span><span>平盘 <b>${flat}</b> 家</span><span>下跌 <b>${down}</b> 家</span></div>
  <div class="breadth-bar" aria-hidden="true" style="grid-template-columns:${up}fr ${flat}fr ${down}fr"><i></i><i></i><i></i></div>
</div>`;
const day = report.match(/<header[^>]*>.*?<span>(.*?)<\/span><\/header>/)[1];
const modal = await readFile('scripts/review-schedule.html', 'utf8');
const page = report
  .replace('<title>', '<title>每日复盘 · 量研台 | ')
  .replace(/<style>[\s\S]*?<\/style>/, '<link rel="icon" href="/mark.svg"><link rel="stylesheet" href="review.css">')
  .replace(/<header[^>]*>.*?<\/header>/, toolbar)
  .replace(/<aside>.*?<\/aside>/, () => sidebar)
  .replace('<article>', '<article id="report" tabindex="-1">')
  .replace(/<em>(.*?)<\/em><h1>(.*?)<\/h1><em>(.*?)<\/em>/, (_, label, title, version) =>
    `<div class="meta"><span>${label}</span><span>${icon('calendar')}${day}</span></div>
     <div class="title"><h1>${title}</h1><span>${version}</span></div>`)
  .replace('<h3>个股涨跌分布</h3>', '<h3>个股涨跌分布</h3>' + split)
  .replace(/<td>([+-][\d.]+%)<\/td>/g, (_, value) => `<td class="${value.startsWith('+') ? 'rise' : 'fall'}">${value}</td>`)
  .replace('<input id="query"', `<div class="search">${icon('search')}<input id="query"`)
  .replace('<output id="matches">', '</div><output id="matches" aria-live="polite">')
  .replace('</article>', next + '</article>')
  .replace(/<nav>.*?<\/nav>/, () => mobile)
  .replace(scripts[0][0], () => modal + '<script src="lookup.js"></script><script src="review.js"></script>')
  .replace('</html>', '</body></html>');
assert(page.includes('id="continue"') && page.includes('class="review-bar"') && !page.includes('<script>'));
assert.equal((page.match(/id="sec\d+"/g) || []).length, 17);
await writeFile(path + 'lookup.js', scripts[0][1]);
await writeFile(path + 'index.html', page);
