# 量研台每日复盘推送交接（临时）

截至 2026-12-28 08:18，北京时间。**三条两分钟试推均获平台受理，飞书和企业微信群已实收，个人微信仍待收件端确认。正式行情摘要尚未验收。**

## 给网页版的接续说明

目标是让读者免注册、免行情 Key 阅读[完整教学样例](https://quantdash-marketlab.pages.dev/review/)，在网页验证接收渠道后，由量研台定时推送真实收盘数字摘要。无需读者运行脚本。教学样例与正式推送分开。三个渠道各有一个已验证的测试订阅，接手时先读下方验收记录。

本轮只更新[配置步骤和截图](../recap-setup.md)、验证码提示、[后台入口](../hosted-recap.md#管理与统计)和测试。页面仅显示所选渠道的引导。后台入口打开当前浏览器的个人设置。保持既有调度、渠道凭据和订阅时间不变。截图由本地隔离浏览器生成，图中的日期和统计是测试数据。

## 发布后核对

- [PR #8](https://github.com/Carlosxiaoqing/AI-MarketLab/pull/8) 已合并到 `main`，应用代码对应 `e176a0f`。Cloudflare Pages 正式版已更新到 [`web-my6iv8o1`](https://quantdash-marketlab.pages.dev/release.json)。本次未重新部署私有推送 Worker。
- 发布后从公网读取首页、复盘页、后台及相关脚本样式，与本地已测文件逐字节一致。未登录的新浏览器查询订阅列表返回 HTTP 200、空列表、自动取数已配置。未登录访问看板数据返回 HTTP 401。此次只读核对未触发试推，未验证真实收盘取数。

## 生产试推记录

用户在[订阅页](https://quantdash-marketlab.pages.dev/review/#subscribe)验证渠道、设置时间后，由服务端调度。以下记录来自生产版本 `web-my5un8f7`。每条均在入队后 120 秒计划投递，后台由 `queued` 更新为 `sent`。试推与正式复盘共用调度器，试推不取行情，正式投递计数仍为 0。

| 渠道 | 计划时间 | 后台记录受理 | 延迟 | 收件证据 |
| --- | --- | --- | --- | --- |
| 个人微信 | 12-27 21:10:20.017 | 21:10:22.061 | 2.044 秒 | Server酱 Turbo 日志匹配，上游返回 `errcode=0`，未核对微信正文 |
| 飞书 | 12-27 21:41:23.465 | 21:41:23.953 | 488 毫秒 | 开启签名校验，群内正文编号和计划时间与后台一致 |
| 企业微信 | 12-28 08:00:34.488 | 08:00:34.885 | 397 毫秒 | 群内正文编号和计划时间与后台一致，未见重复试推 |

延迟按后台记录受理时间减计划时间计算，收件端的实际延迟未知。

## 下次接手先只读核对

1. 三个渠道的首次正式复盘计划在 2026-12-28 18:30。当天在[管理后台](https://quantdash-marketlab.pages.dev/admin/)选「今天」，核对摘要日期、各渠道正式投递状态及条数。跨日接手时选择覆盖 12 月 28 日的周期，避免把多日合计当作单日结果。将「定时试推记录」单独核对。缺少当日数据时，调度器最多等待约一小时，可在 19:36 复核。不要重发、补发、发送验证码或改动订阅。
2. 有权限时逐渠道核对收件正文的交易日、数字摘要及有无重复。个人微信还需核对上次试推。只允许核对专用单人测试群，无法确认群或人数时跳过。不得进入其他现有群或邀请任何人。
3. 网页版可能无法访问原本机文件、登录态或生产权限。缺证据时标注待核验。只补充脱敏结论，不提交原始日志、消息编号、凭据或未脱敏截图。既有行情授权仅限服务端每天共用一次取数，向订阅者发送数字摘要。
4. 个人微信用的是有期限和每日额度的应用子密钥。排查前先确认有效期、额度及默认消息通道。当前发送遵循 Server酱 账户默认通道，不要在排查中改动其他应用的配置。

## 开发入口

- 订阅表单在 `scripts/review-schedule.html`，交互和样式在 `public/review/review.js`、`public/review/review.css`。执行 `node scripts/prepare-review.mjs` 生成页面，避免手改生成文件。
- 调度和统计见 `deploy/recap-worker.ts`，渠道适配见 `deploy/recap-channels.ts`，行情摘要见 `deploy/recap-data.ts`，看板见 `public/admin/`。详见[推送与运营看板](../hosted-recap.md)。
- 交互验收参考 [W02 对话框回焦](https://github.com/radix-ui/primitives/blob/ec476796b2129e7f0de36c0cebcb8ca45b9c11f7/packages/react/dialog/src/dialog.tsx#L515-L541) 和 [I05 W3C APG](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)。切换渠道清空敏感输入，提交失败保留当前输入并聚焦可见字段，关闭后焦点回到入口。

## 本轮离线验收

Node 24 类型检查与 141 项测试通过。Pages 构建及产物校验、浏览器 Python、两层 Worker 与 SQLite 集成测试通过。订阅页和后台在 1280、390、320 像素宽度通过浏览器回归，另测了 320 × 460 下错误回焦。订阅、管理和第三方请求使用模拟数据，未触发真实消息。

在仓库根目录使用 Node 24，首次安装执行 `npm ci`。首次准备浏览器运行时需联网下载锁定的依赖。以下回归不需要真实推送凭据。

```sh
node --import tsx --test tests/recap-worker.test.ts tests/recap-channels.test.ts tests/recap-data.test.ts
npm run lint && npm test
npm run python:browser:prepare
npm run build:cloudflare && npm run test:cloudflare-artifacts
node scripts/check-recap-service.mjs && npm run test:browser-python
```

浏览器检查需安装 Playwright 的 Chromium 或设置 `CHROMIUM_PATH`。在另一个终端运行 `npx wrangler pages dev dist-cloudflare --ip 127.0.0.1 --port 8788`，再执行 `node scripts/check-review.mjs && node scripts/check-admin.mjs`。指定 `SHOTS` 输出到临时目录可重新生成示例截图。
