# 公网试运行部署

## 每日复盘与管理统计

[每日复盘正式入口](https://quantdash-marketlab.pages.dev/review/) 和量研台首页使用同一个 Pages 项目。2026 年 12 月 27 日发布的 `web-my5p1970` 已在生产站验证首页、复盘、下载、静态资源、健康检查和版本号。独立的 `daily-review` 分支用于上线前验收，`npm run deploy:review` 只部署该分支。

当前 Worker 使用三段式事件日志，不再写入旧版 D1 统计表，也不提供旧后台和日报接口。旧库仅供[历史汇总](docs/lab-stats.md)。核对新增操作时使用[主站实时看板](docs/lab-live.md)，从接入日志流后开始计数。若需回退，旧生产部署的版本号为 `web-mxx2q1zd`，Pages 部署前缀为 `3ba81575`。

正式站首页与 AI 工具直接链接到同站 `/review/`。阅读、检索和下载走静态资源。教学文件来自 `quantdash-skills` 的 `skills/market-report/scripts/demo.py --out 新目录`。只可用已复核的合成产物更新 `public/review/sample.html.txt` 和 `sample.md`，禁止放入真实报告、快照、密钥或日志。`npm run dev` 和构建均会生成在线页面，检索脚本由同源文件加载。离线 HTML 不含埋点或推送配置。

本地运行 Pages 预览后，用 `node scripts/check-review.mjs` 验证 1280、390、320 三种屏宽、下载内容一致性、定时表单、检索、DNT 和无行情请求。用 `python3 -m unittest discover -s tests -p 'test_lab*.py'` 回归管理工具。可用 `python3 scripts/lab-live.py` 在已经登录 Cloudflare 的管理员电脑直接启动[实时看板](docs/lab-live.md)，也可[导入离线日志](docs/lab-dashboard.md)。

操作上报仅接受同源 POST 和预定枚举，正文最多 96 字节。上报接口与行情独立计数，每个 Worker 实例限制每 IP 每分钟 60 次、合计 1200 次。两个行情代理各自对同一 Key 的短期摘要和来源 IP 设限，浏览器 Python 每分钟各 60 次，页面行情各 240 次。摘要只存在于实例内存的限流窗口，不写日志。触发应用层限制时返回 429 与 Retry-After。多实例、重启和不同地区会分开计数，无法保证全站硬上限。反向代理校验不代表用户身份，公开统计也不能用来计费。服务端不接收推送地址或订阅任务。

## Cloudflare 浏览器 Python 测试版

生产项目为 `quantdash-marketlab`，分支为 `main`。统一使用 https://quantdash-marketlab.pages.dev/ ，无需绑定域名或设置 DNS。

设置 CLOUDFLARE_ACCOUNT_ID 和具有 Pages 编辑权限的 CLOUDFLARE_API_TOKEN。运行 `python3 scripts/lab-domain.py` 只读核对项目。

完成下方构建与测试后执行 `npm run deploy:cloudflare`，核对 https://quantdash-marketlab.pages.dev/release.json 与 dist-cloudflare/release.json 的 releaseId 一致。

此版本使用 Pyodide，在访问者浏览器的独立 Web Worker 中运行 Python，无需登录或 Workers Paid。每次创建全新环境，完成、停止或超时后终止 Worker；加载最多 180 秒，执行最多 180 秒（3 分钟），两者分别计时。关闭页面后不能恢复任务。首次下载运行时与依赖约 22 MiB，由本网站同源提供；浏览器缓存可减少后续下载，但初始化仍有开销。设备内存和 CPU 由浏览器管理，没有服务端容器的硬性内存或进程配额；手机和旧浏览器需实机试用。

首次在新机器构建前运行 `npm run python:browser:prepare`，下载固定版本 Pyodide、NumPy、pandas、requests、httpx、QuantDash 和 openpyxl，并准备 Matplotlib、SciPy、scikit-learn、statsmodels 扩展组。扩展组只在资源成功准备后显示，用户勾选后才由浏览器加载。`deploy/browser-python-assets.json` 记录来源及 SHA-256，构建时再次校验；任一文件超过 Pages 的 25 MiB 限制则拒绝准备。大文件位于忽略目录 `public/python/`，不包含任何私钥或账户数据。`npm run test:browser-python` 在 Node 中实际加载相同 WASM、运行中文输出、表格、SDK 的模拟网络适配和 Excel；这不代替手机验收或使用真实密钥查询。

本地启动 npx wrangler pages dev dist-cloudflare --port 8788，再运行 node scripts/check-studio.mjs，使用 CHROMIUM_PATH 指定系统 Chromium。该验收使用模拟上游响应。

页面行情和所有内置 Python 查询示例均需访问者自己的 QuantDash 行情密钥。SDK、Excel 和 Requests 在运行时独立查询 API，不读取上方图表快照。密钥只保存在页面内存中，刷新清除；内置示例、策略模板和自定义代码默认使用当前密钥；用户可在运行前取消勾选，选择在当前页面保留。结果预览最多 500 行、40 列，输出约 256,000 字符、4,000 行；下载仅提供 xlsx/csv/txt/json，最多 10 个、合计 10 MiB，文件和变量不跨运行保留。

浏览器没有普通 Python 的原始网络套接字。同步 SDK/httpx 和 requests 经浏览器 Worker 内的 XMLHttpRequest 适配，只代理固定 QuantDash HTTPS 读取接口；不支持任意外部地址、写接口或重定向，异步客户端不保证兼容。代理不记录密钥、不缓存认证行情，限制请求体 256 KiB、响应 4 MiB、请求 20 秒、每 IP 每分钟 60 次、每 isolate 每分钟 120 次及最多 8 个并发。页面通过独立的 POST /api/market/http 认证代理查询；自动刷新默认关闭，开启后每分钟查询当前标的的报价与历史图表，手动刷新和切换标的/周期会各查询一次。页面代理每 IP 240 次/分钟、每 isolate 2400 次/分钟、16 并发，不缓存认证响应，保留相同固定上游、读取接口、大小和超时边界。上游 401 停止、403 停止对应查询、429 按 Retry-After / retry_after_ms 退避；用户套餐仍可能不允许该频率。失败保留当前密钥已加载的数据并标记，换密钥/清除时清空并取消旧请求。缓存和限流仅在单个 Worker isolate 生效，不是持久化或全站额度；Cloudflare 免费服务本身仍有额度与可用性限制。

Worker 无主页面 DOM 权限，但 Python 可使用其 Worker 的 Web API，不能把 Python 导入限制当成安全边界。只执行可信代码，尤其填入自己的密钥时。CSP 限制脚本和连接到同源；不存在用户代码上传或云端执行接口。部署使用独立 Pages 项目，不改动腾讯云已有服务或 DNS。

发布后验证页面、WASM/依赖资源、安全响应头、真实行情中文编码、数据代理边界及服务端执行接口拒绝行为，再用电脑与手机运行示例、停止死循环、下载 Excel。Cloudflare 部署成功不代表中国大陆各网络可达。真实密钥 SDK 查询、手机性能和各运营商网络需分别记录验证结果。

## 浏览器版运行保障（2026-10-21）

- 构建生成 _routes.json，只有 /api/*、/healthz、/readyz 进入 Worker。静态资源由 _headers 设置同一组安全响应头；版本化 Python 资源和带哈希前端资源长缓存，入口 HTML 重新验证。X-QuantDash-Handler 可验证静态/API 分流，X-QuantDash-Version 和 release.json 可核对版本。
- 默认 Excel 通过当前密钥独立查询 API，包含“行情数据”和“数据说明”，记录股票、周期、API 来源、市场时区、接口源单位、行情时间范围和查询完成时间。120 分钟由相邻实际 60 分钟线合成；外部元数据按文本写入，避免成为 Excel 公式。
- 默认 SDK、Requests 示例显式请求不复权价格；策略 Python 模板使用前复权（比例）价格，查询失败不自动降为不复权。教学卡片及其回测弹窗共用教学数据，行情页回测使用当前行情；所有策略统一预热 35 根后开始统计。教学回测按可分份额计算，固定费用/滑点；复权回测中的成交价和份额为复权口径，不单独模拟分红入账、送股或拆股后的真实股数，也不完整模拟交割、整手和涨跌停。行情页的不复权回测提示跨除权日期可能失真。
- 自定义代码与外部载入模板默认不共享行情密钥，重新编辑后需再次允许。仅在信任代码时授权。
- /api/diagnostics 仅接收固定枚举的结果、阶段、耗时、初始化耗时与错误类别，拒绝代码、密钥、消息正文、URL 等额外字段；校验来源、大小并限流。结构化日志只有操作组、状态、耗时、版本及每 isolate 的分钟汇总，错误样本有上限，不记录 URL、IP、请求/响应正文或认证头。客户端数据属于自报诊断，不用于安全证明、计费或精确全站配额。
- 本次提供实时诊断事件和内存汇总，没有启用外部持久化统计服务或定时告警。可在 Cloudflare 日志/实时尾日志中按 request_error、request_summary、python_run 及版本排查；日志保存能力以账户现有配置为准。帮助页诊断只包含本页计数、最后运行阶段/耗时及基本能力检测，刷新清空。
- Python 依赖集合保持固定，先用新增阶段耗时和真实设备数据评估按需加载收益；每次独立 Worker 继续保留。加载/执行分别最多 180 秒，没有放宽预览、文件等限制。

本地检查：npm run lint、npm test、npm run test:browser-python、npm run test:browser-export、npm run build:cloudflare、npm run test:cloudflare-artifacts。启动 8788 服务后运行 npm run test:browser-export-ui，或用 node scripts/check-browser-ui.mjs 执行相同的认证链路验收；3 分钟执行超时仍由独立 Worker 调度测试覆盖。公网通过 BROWSER_TEST_URL 指向现有测试站，始终使用独立无头浏览器。

待手工验收：实体 iPhone/Safari、Android/低内存设备；不同运营商网络下的冷/热加载；有效密钥的正常查询、权限不足、额度不足和超时；多浏览客户端同时访问相同/不同股票。记录设备/浏览器版本、网络、初始化/执行耗时及结果，不在报告保存密钥。模拟尺寸、单机回归或模拟上游不能替代这些验收。

## 本地版本与回退

源码已建立本地 Git 基线，未创建或推送远程仓库。data/、私钥格式、.env*（示例除外）、运行资源和所有 outputs/ 均忽略；提交前检查暂存文件清单。发布记录关联源码提交、构建版本、资源清单哈希及 Cloudflare 固定部署地址。恢复源码前保存未提交修改，再按选定提交恢复；网站回退选取已验收的历史 Pages 部署。Git 不备份被忽略的凭据、运行资源或数据，凭据继续使用现有安全存储。

以下为独立的 Linux 服务端执行方案，Cloudflare 浏览器版不使用它的账户、队列或容器配置。该方案以 20 人在线浏览、全站最多 2 个 Python 任务并发为**待验收目标**，不代表已测出的容量。页面公开，服务端 Python 运行需使用所有者创建的邀请账户。

## 环境与隔离

适用于 Linux amd64，生产 Python 为 3.12；CPU/内存预算按 2 核、4 GB 的小范围试运行准备。宿主机需要 Docker Engine、Compose 插件及已注册为 runsc 的 gVisor runtime。先确认服务器发行版，再按官方安装步骤配置：

- https://gvisor.dev/docs/user_guide/install/
- https://gvisor.dev/docs/user_guide/quick_start/docker/
- https://docs.docker.com/engine/containers/resource_constraints/

检查 docker info 的 Runtimes 中有 runsc。缺少 runtime 或 Python 镜像时，worker 启动失败，不会退回宿主机执行。不要通过改成普通 runc 或宿主机 Python 来绕过失败。

每份代码在独立临时容器中执行：runsc、非 root、只读根目录、无宿主机挂载、无 Docker socket、network=none、移除 capabilities、禁止提权。每任务 CPU 上限 0.75 核、内存/内存加交换上限 768 MiB、最多 32 个进程/线程，只有 64 MiB 的 /tmp 可写，最多运行 180 秒。NumPy/BLAS 默认单线程。

Python 容器没有网络接口出口。同步 QuantDash SDK（httpx）和 requests 的网络请求通过 stdin/stdout 通道交给 worker；worker 仅允许 HTTPS api.quantdash.net 的指定行情读取接口，校验并固定公网 IPv4、拒绝跳转，过滤请求头。每任务最多 20 次请求、单次响应 8 MiB、累计 16 MiB；整个 Python 服务默认每日网络读取预算 2 GiB，行情代理为 4 GiB，进程重启会重置预算。任意网络访问、自选 API 域名、异步客户端和未列入白名单的接口不保证可用；应明确扩展策略后再开放。

worker 是受信控制面，持有 Docker daemon socket，相当于具有宿主机管理权限；web 和 Python 任务均看不到该 socket。仅通过内部网络和随机令牌连接 worker，7000/3000 端口都不发布到宿主机。该 worker 主机只运行本项目，不能混放其他敏感业务。若面向更大范围的陌生用户，应把执行器放到独立机器，并持续更新宿主机和 gVisor。隔离措施不能保证不存在未知漏洞。

## 首次准备

1. 完成备案并确认域名访问条件。首次备案审核中不启动公网网站入口。
2. 只放行网站 80/443；SSH 仅允许管理来源。不要开放 3000、7000 或 Docker TCP API。已有系统如使用 80/443，先解决端口冲突。
3. 在项目目录运行（示例域名、邮箱需要替换）：

~~~bash
node scripts/init-env.mjs www.example.com you@example.com
chmod 600 .env.production
~~~

脚本生成随机 SESSION_SECRET、WORKER_TOKEN，并使用独占创建，避免覆盖现有配置。填写 .env.production 中真实的 ICP_RECORD；页面页脚会显示并链接工信部。APP_ORIGIN 必须与最终 HTTPS 访问域名完全一致，不能带尾部斜杠。不要将该文件、users 卷、测试密码文件发到聊天或提交到仓库。

4. 先构建所有镜像：

~~~bash
docker compose --env-file .env.production --profile build build --pull
~~~

Python 依赖从 requirements.lock 安装并检查 SHA-256；此锁只适用于 Python 3.12/Linux amd64。镜像基础标签会随安全更新变化；验收时记录构建后的镜像 ID，并给上一版本保留标签用于回滚。

5. 在开放公网前先验收真实沙盒。此命令启动临时控制容器，运行隔离检查，不发布网站端口：

~~~bash
docker compose --env-file .env.production run --rm --no-deps worker node dist-server/check-sandbox.js
~~~

不要在已有 worker 正在处理任务时运行这个检查：其启动清理会回收同一 Docker 主机上带 quantdash.managed 标签的遗留任务。因此当前设计只支持每台 Docker 主机一个 worker。检查覆盖宿主机文件不可见、元数据地址拒绝、两任务并发及第三任务排队。CPU/内存压力与真实 SDK 上游连通性仍需在服务器另外验收。

## 启动和邀请账户

备案通过、DNS 指向本机、证书验证端口可达后：

~~~bash
docker compose --env-file .env.production up -d
docker compose --env-file .env.production ps
docker compose --env-file .env.production exec -T web node dist-server/manage-users.js add alice
~~~

add 自动生成密码，仅在命令输出中显示一次，磁盘只保存 scrypt 哈希。通过私密渠道交给朋友。再次 add 同名账户会重置密码并撤销其旧会话；remove 删除账户，list 列出账户。命令通过文件锁避免相互覆盖，最多 100 个邀请账户。

~~~bash
docker compose --env-file .env.production exec -T web node dist-server/manage-users.js list
docker compose --env-file .env.production exec -T web node dist-server/manage-users.js remove alice
~~~

登录 Cookie 为 Secure、HttpOnly、SameSite=Strict，8 小时到期；写操作检查 Origin 和 CSRF。注销撤销信息保存到 users 卷，重启后仍生效。删除账户不会自动停止其已经开始的任务，任务仍受 180 秒上限约束。

Key 只在页面内存中保留，刷新或退出账户后清除。每次执行单独传入用户自己的 Key；不配置平台共用 Key。代码本身可以读取传给它的 Key，因此用户仍需确认所执行代码的用途。已知 Key 在控制台和表格结果中做脱敏，但不保证能识别编码、分段或转换后的敏感值。

## 队列与结果

- 全站 2 个运行任务，最多 20 个等待任务；同一账户最多 1 个未完成任务。
- 排队最长 60 秒，执行最长 180 秒。排队超时提示重试，未执行代码不继续保留。
- 每账户最多 30 次/小时、100 次/天，全站最多 600 次/天；限额从进程启动计算，重启会重置配额。账户登录与 IP 请求另有限流。
- 结果最多保留 5 分钟、最多 20 份，只能由提交账户读取。服务重启后队列和结果不保留；旧沙盒在新 worker 启动时清理。
- 控制台最多 512 KiB UTF-8、2,000 行；表格最多 5,000 行/100 列，总结果过大时省略表格并给出提示。网页每页显示 100 行。
- 断开查看时前端尽力取消任务；关浏览器、断网不保证取消请求送达，可重新登录后点击“恢复未完成任务”。后端超时始终生效。
- Docker 不保存任务容器日志；应用日志只记录账户、任务 ID 等事件，不记录提交代码、密码或 Key。

行情服务使用固定来源、路由和参数白名单，限制响应/超时，做共享短缓存和同请求合并。失败时返回真实失败，前端保留并标记上次数据；不会生成伪行情。

## 试运行验收

代码中的单元/HTTP 集成测试并不能代替 Linux 运行时验收。本地系统与生产 Python 版本不同也应记录。

1. 未登录可浏览，不能运行；账户可登录，错误密码、跨站写请求、其他账户任务均被拒绝。
2. 用 3 个邀请账户提交短任务，看到 2 个运行、1 个排队；能取消和恢复，并确认没有遗留容器。
3. 验证正常 QuantDash SDK 查询以及拒绝内网、元数据、任意外部域名；确认不能读取宿主机文件。
4. 监测全系统及任务容器的 CPU、RSS/内存、OOM、磁盘和网络；验证超时、内存超限后服务仍正常。
5. /healthz 检查 web 存活；/readyz 要求 worker 就绪，失败时不要宣布完整上线。
6. 20 个并发浏览客户端的有限压测：

~~~bash
node scripts/trial-load.mjs https://www.example.com --allow-remote
~~~

仅用于自己的服务；默认约 20 秒。输出成功/失败数及 p95 请求耗时。建议页面与缓存行情请求 p95 小于 2 秒、无非预期 5xx/OOM；外部行情接口异常需单独记录。此脚本不验证真实 Python 并发资源容量，也不涵盖所有不同股票组合，要配合真实朋友试用和不同标的测试。

## 运维、更新与回滚

Compose 为服务日志设置 10 MiB × 3 份轮转；持续监控 users 卷、TLS 证书卷、磁盘、剩余流量及进程内队列。不要依赖这些限制抵御大规模 DDoS。

备份 users 卷（账户哈希和会话撤销记录）及 .env.production；证书卷可另行备份。备份加密存放，恢复后检查权限，泄露时更换 SESSION_SECRET 并重置账户密码。不要将 Docker socket 或 users 卷挂载到任务镜像。

更新前给当前镜像标记上一版本并记录配置；构建后先做验收，再重建服务。更新会终止当前任务，应提前通知朋友。回滚恢复上一版本 web/worker/Python 镜像与对应配置后重建服务，不删除 users 卷。不要使用 docker compose down -v 进行常规更新。

## MarketLab 品牌与入口

手动工作流 Deploy verified MarketLab 仅 main 可用。仓库 Secrets 需配置 CLOUDFLARE_API_TOKEN 和 CLOUDFLARE_ACCOUNT_ID。无需 DNS 权限或行情密钥。

保留旧站项目 `marketlab-web`，不要覆盖。

页面显示量研台 / MarketLab；新建的 Python 示例使用 QuantDash 官方 SDK，浏览器和原 Python runner 仍提供 `marketlab.Client` 与 MARKETLAB_API_KEY 兼容入口供旧代码使用。底层行情域名、认证头与网络白名单不变。不改动腾讯云业务、DNS 或付费计划。品牌验收输出位于 `outputs/marketlab-rebrand-20261022/`。

旧站跳转脚本独立维护，不在当前项目部署范围内。
