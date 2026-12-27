# 每日复盘推送与运营看板

## 接收与管理

从[定时推送](https://quantdash-marketlab.pages.dev/review/#subscribe)选择接收渠道与北京时间，每个浏览器可同时管理三种渠道，每种一个接收方。

- 飞书群粘贴自定义机器人的完整 Webhook，启用签名时同时填写签名密钥。若开启关键词检查，需允许 QuantDash。
- 企业微信群粘贴群机器人的完整 Webhook。
- 个人微信使用 [Server酱 Turbo](https://sct.ftqq.com/) 的 SCT SendKey，先在服务商处绑定接收微信。投递受服务商配额和微信通知设置影响。

点击发送验证码会发出一条真实消息。验证码 10 分钟有效，最多尝试 5 次。验证通过前不会创建订阅。更换接收方需重新验证。切换设备、丢失 Cookie 或一年后，可凭同一渠道重验接管，旧浏览器随即失去这条管理权限。取消将删除订阅和凭据，已经发给平台的请求无法撤回。

## 发送逻辑

周一到周五 15:10 至 23:59 调度，时间已过就从下一个工作日开始。浏览器无须保持打开。首个任务到期时检查当天正式摘要。若没有，按北京时间每天最多一次，从 QuantDash 批量获取上证、深证成指、创业板指最近两日未复权日线。三者日期须一致且为当天。沪深成交额只合计前两项，避免重复统计创业板。

若取数失败、休市或数据过旧，不会发送样例或旧报告。缺数据的任务每五分钟复查服务器是否已有当天摘要，最长约一小时且不跨日。可在此窗口内由管理员发布当天正式摘要补充。为避免重复发送，按接收地址和日期在发出前登记，网络结果未知时不自动重发。

## 管理与统计

首页页脚的[管理后台](https://quantdash-marketlab.pages.dev/admin/)仅供管理员登录，账号为 admin，会话 8 小时有效。看板按北京时间聚合访问、来源、功能使用、取数、Python 运行、注册外跳、订阅和投递状态。事件保留近 90 天，投递记录约 30 天，摘要仅保留今天和昨天。受理只代表平台确认。访问按次数统计，尊重关闭统计、DNT 和 GPC，不回填旧日志，也不能据此判断实际注册或付款。

若有已审核且有权发送的当日正式报告，可在收盘后上传 market-report v0.2.5 的 Markdown（最大 8 MiB）。只提取并保留数字摘要。新内容供尚未投递的任务使用，同一用户当天不会收到更新版。格式检查无法核实内容来源，上传前请人工核对日期、数据和发布权限。

## 上线与维护

1. 使用 Node 24 和仓库锁定的依赖。私有 Worker 配置见 wrangler.recap.jsonc。不要启用公网路由和预览地址。首次部署使用 Wrangler 的 --secrets-file 选项配合权限 0600 的临时 JSON 文件，部署后移除临时文件。后续发布沿用同一份机密配置。
   - LAB_MASTER 为加密安全随机生成的 32 字节密钥，以标准 Base64 保存。务必安全备份。直接更换将导致已存凭据无法解密、接收地址无法去重。
   - LAB_ADMIN_HASH 为高熵随机口令（至少 24 个随机字节）的 SHA-256 小写十六进制摘要。禁止使用易猜口令。更换后已有会话到期前仍然有效。
   - RECAP_API_KEY 仅供服务器取数，应使用已授权向订阅者发送数字摘要的凭据。
2. 部署 quantdash-marketlab-recap，使用配置中的 SQLite Durable Object 与[定时闹钟](https://developers.cloudflare.com/durable-objects/api/alarms/)。无需另开 Cron。推送凭据用 AES-GCM 加密，地址仅允许已支持的平台，不跟随重定向。生产环境请勿记录请求体、Cookie 或出站 URL。
3. 正式 Pages 项目设置 [Service binding](https://developers.cloudflare.com/pages/functions/bindings/)，变量 RECAP 指向上述 Worker。直接上传 ZIP 时应先在控制台设置绑定。仅对正式站开放，预览环境不绑定。
4. 运行 npm run lint、npm test、npm run build:cloudflare 与 npm run test:cloudflare-artifacts，再用 node scripts/check-recap-service.mjs 验证两个 Worker 及 SQLite。Chrome 验收脚本为 scripts/check-admin.mjs、scripts/check-review.mjs 和 scripts/check-workspace-stability.mjs。测试的第三方请求使用模拟响应。
5. 发布 Pages 后核对 release.json、订阅列表、后台未登录拒绝、登录、读取看板与退出。只读验收无需发验证码。前端回退不会暂停已有任务。如需维护，保留私有 Worker 和存储，避免删除命名空间。
