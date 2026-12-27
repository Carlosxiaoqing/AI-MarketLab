// Only the reviewed, public, synthetic Skill fixture belongs here. Never ingest user reports.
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
const toolbar = `
<div class="review-bar">
  <a href="/" class="back">← 量研台</a>
  <div class="review-actions">
    <a href="sample.html.txt" download="QuantDash-教学复盘.html" data-step="download">下载 HTML</a>
    <a href="sample.md" download="QuantDash-教学复盘.md" data-step="download">Markdown</a>
    <button type="button" class="accent" data-schedule aria-haspopup="dialog" hidden>定时推送</button>
  </div>
</div>`;
const next = `
<section id="continue" aria-labelledby="next-title">
  <h2 id="next-title">用真实行情做自己的复盘</h2>
  <p>在本机安装 QuantDash Skills，配置个人行情 Key，然后把下面的任务交给 AI。真实取数会使用你的额度，部分数据需要相应权限。</p>
  <p id="task">用 market-report 复盘最近一个已收盘的 A 股交易日。核对行情覆盖和消息来源，生成完整的 HTML 和 Markdown。缺少关键数据时保留草稿并说明原因。</p>
  <div class="review-actions">
    <button type="button" data-copy="task" hidden>复制任务</button>
    <a href="/?template=ai" class="accent" data-step="install">安装 Skill ↗</a>
    <a href="https://quantdash.net/auth/register/" target="_blank" rel="noreferrer" data-step="signup">获取个人 Key ↗</a>
    <button type="button" data-schedule aria-haspopup="dialog" hidden>定时推送</button>
  </div>
  <small role="status"></small>
  <p class="privacy">预览版仅上报操作和来源标签，不记录搜索词、凭据或推送设置。支持 DNT 与 GPC。<button type="button" id="privacy" hidden>关闭本浏览器的操作统计</button></p>
</section>`;
const modal = await readFile('scripts/review-schedule.html', 'utf8');
const page = report
  .replace('<title>', '<title>每日复盘 · 量研台 | ')
  .replace('</style>', '</style><link rel="stylesheet" href="review.css">')
  .replace('</header>', '</header>' + toolbar)
  .replace('</aside>', '<hr><a href="#continue">生成我的复盘 →</a></aside>')
  .replace('</article>', next + '</article>')
  .replace(scripts[0][0], () => modal + '<script src="lookup.js"></script><script src="review.js"></script>');
assert(page.includes('id="continue"') && page.includes('class="review-bar"') && !page.includes('<script>'));
await writeFile(path + 'lookup.js', scripts[0][1]);
await writeFile(path + 'index.html', page);
