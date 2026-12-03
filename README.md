# 量研台 · MarketLab

React + TypeScript 行情与策略教学网站，Express 提供生产静态页面、受控行情代理、邀请账户和 Python 任务 API。试运行目标是 20 人在线浏览、2 个 Python 任务并发，实际容量需在目标服务器验收。

Cloudflare 测试站另提供**浏览器内 Python**：使用访问者电脑或手机，无需邀请账号或付费沙盒。首次运行下载约 22 MiB 环境，支持停止、pandas 表格和 Excel 下载；页面行情需要 QuantDash Key，默认 Python 练习和导出读取已加载图表数据，不会额外查询行情；QuantDash SDK 和 Requests 示例会独立查询并使用额度。新机器先 `npm run python:browser:prepare`，再 `npm run build:cloudflare`；用 `npm run test:browser-python` 验证实际 WASM。详细边界见 DEPLOYMENT.md 的 Cloudflare 部分。以下邀请账户和 gVisor 要求仅适用于 Linux 服务端执行模式。

浏览器版有图表数据练习、图表数据 Excel 导出、QuantDash SDK 查询和 Requests 查询。前两者直接使用已加载的图表快照；后两者通过当前行情密钥独立查询 QuantDash。Excel 包含“图表行情”和“数据说明”，记录股票、周期、来源、时间范围和价格口径。内置 API 查询使用不复权价格（当日分钟接口除外），回测仍是简化的教学模型。

静态网页与 Python 资源直接由 Pages 提供，API 单独进入 Worker；两类响应保留同一组安全头。运行区显示环境准备和执行耗时，文件被省略时给出原因。内置示例、策略模板和自定义代码默认使用当前密钥；运行前可取消勾选，当前页面保留该选择，切换示例、编辑代码或运行结束不会重置。刷新后密钥仍会清除。已知明文密钥在控制台和表格预览中遮盖，不保证识别编码后的值，也不改写用户生成的文件。帮助页可复制不包含代码、密钥和输出正文的运行诊断。

新增检查：npm run test:browser-export 验证真实 WASM 导出与工作簿说明；npm run test:browser-export-ui 验证桌面/手机尺寸、必填密钥、每秒轮询、慢请求不重叠、独立 API 查询与 Excel 导出、401 停止以及清除密钥；构建后用 npm run test:cloudflare-artifacts 检查路由、安全头、缓存及版本一致性。


## 本地开发和检查

需要 Node.js 22.12+。Python 回归测试需安装 requirements.txt 中的依赖；Windows 原有虚拟环境如果引用了其他机器的解释器，应重新创建，或通过 PYTHON_EXECUTABLE 选择有效解释器。

~~~powershell
npm ci
npm run build
npm run user -- add alice
npm run dev
~~~

开发服务器仅监听 127.0.0.1，页面地址与 APP_ORIGIN 要一致（默认 http://localhost:3000）。复制 .env.example 并配置 Linux 隔离 worker 后才能在线执行 Python。网站不再自动启动宿主机 Python，开发和生产均没有这个回退路径。测试直接调用 runner.py 不等于开启公共宿主机执行接口。

~~~powershell
npm run lint
npm test
npm run build
~~~

npm test 包括行情/策略回归、真实 Python/浏览器策略一致性，以及鉴权、CSRF、任务权限、双并发队列、受控代理和 SDK 网络适配测试。可用 PYTHON_EXECUTABLE 指定测试解释器。

## 公网部署

完整步骤、运行额度、隔离边界、账户管理及回滚见 [DEPLOYMENT.md](DEPLOYMENT.md)。compose.yaml 提供 HTTPS 入口、web、worker；Python 镜像从 Python 3.12/Linux amd64 的带哈希 requirements.lock 构建。生产环境必须有 gVisor runsc，缺失时拒绝运行代码。

页面可公开浏览，在线运行须登录邀请账户。运行任务由独立沙盒执行：全站 2 个运行、最多 20 个等待，每账户 1 个未完成任务，等待 60 秒、运行 180 秒超时。关闭页面后可登录并恢复查看未完成任务，或取消任务。

邀请账户由你作为网站管理员创建，无需向腾讯云或其他平台申请，也没有公开注册入口。本机测试时在项目目录运行 `npm run user -- add testuser`，终端会显示生成的密码（仅显示一次），用它登录页面即可；`npm run user -- list` 可查看已有账号。再次添加同名账号会重置密码并使旧会话失效。账号仅在对应环境生效，部署后应按 DEPLOYMENT.md 在服务器上创建朋友使用的账号。登录不会自动配置 Python worker，在线执行仍需连接 Linux 隔离运行服务。

API Key 仅存在页面内存中，刷新或退出运行账户后清除。每次运行通过独立输入传给该任务，不写入生成的示例代码或应用日志。Python 可以读取它，因此用户仍需确认代码用途。只开放同步 SDK/httpx 和 requests 的指定 QuantDash 行情读取接口，其他网络请求会被拒绝。

控制台上限 512 KiB UTF-8/2,000 行，DataFrame 预览最多 5,000 行、100 列，总结果上限 4 MiB；网页按 100 行分页。原始 df 的处理范围由代码决定，预览限制不改变计算数据。

生产任务使用真正的系统隔离；runner.py 中的语法和导入限制只是额外约束，不构成安全边界。worker 控制面持有 Docker socket，不能公开其端口或向任务挂载该 socket。

## Strategy teaching backtests

Five examples are included: fixed-amount periodic investing, MA crossover, RSI/Bollinger, MACD crossover, and Donchian breakout. Order-book imbalance is an observation tool on the depth page and has no invented historical return.

Signals use completed candles and fill at the next candle's open. The model charges 0.03% commission and 0.05% slippage per side, skips zero-volume fills, uses fractional units and starts each strategy and its buy-and-hold benchmark with 100,000 cash. DCA spends 1,000 including fees every five candles; unused cash stays in NAV and earns no interest. Holdings remain marked to the final close. Win rate uses closed trades only; no closed trades means no win-rate value. Profit factor is unavailable without losing closed trades. Market-specific settlement, board lots and price-limit fills are not modeled.

Indicators, parameters and execution rules are matched between the browser engine and generated Python programs. Python queries its SDK independently; source, adjustment, requested sample and retrieval time can change numerical results. The page labels API, simulated and mixed candles. Missing/invalid data never returns fabricated performance.

The cards support left/right arrows, keyboard arrows when the track is focused, and touch scrolling with the bottom scrollbar hidden.

Run the regression suite with `npm test` (requires Python dependencies from `python_sandbox/requirements.txt`). It includes actual sandbox Python/browser parity for all five strategies. Run `npm run lint` and `npm run build` for TypeScript and production-bundle checks.


## 行情数据口径

当前页面行情统一使用访问者提供的 QuantDash API 密钥，不再自动回退东方财富、腾讯或新浪。密钥只在页面内存中保留，刷新清除；切换或清除密钥时取消旧请求并清空已加载行情。代码中保留的旧公开数据适配用于历史回归，当前页面不调用它们；标的搜索仅用公开接口查询名称/代码，不用于价格。

前台且开启自动刷新时，当前股票与四个 A 股指数合并为一个报价请求，历史图表独立每秒查询一次；慢请求不重叠。指数批量查询无权限时只查询当前股票，未返回的指数显示 --。每秒查询不保证上游每秒更新或零延迟；报价显示接口时间，图表的“拉取”是网站查询成功时间。401 暂停查询，403 暂停对应查询，429 按接口等待时间退避，其他异常指数退避至 30 秒；恢复前台、修改密钥或手动刷新可重新发起。

API 时间戳按毫秒转换到对应市场时区；成交量保留接口源单位，不猜测手/股。K 线显式请求不复权，月/季/年映射为 1M/1Q/1Y。120 分钟线由同一市场日期的相邻两根实际 60 分钟线合成，末组可能未完成；分时使用当日分钟线的收盘价，不伪造逐笔成交或 VWAP。页面报价不回写历史 K 线，不按电脑时间补点。

代理不缓存认证行情，也不持久化密钥；失败时仅保留当前密钥已加载的真实数据，并标记异常。真实有效密钥、市场权限、实际延迟和用户套餐是否允许约 120 次/分钟页面请求仍待实测。不得将模拟响应测试称为真实行情时效验收。

## 品牌与发布地址

当前名称为量研台 / MarketLab。新的 Cloudflare Pages 发布项目为 `marketlab`（`npm run deploy:cloudflare` 与 `wrangler.jsonc` 的默认目标）。若该账户下名称可用，预览地址为 https://marketlab.pages.dev/ 。

已上线的旧站 https://marketlab-web.pages.dev/（项目 `marketlab-web`）请保留，不要覆盖，也不要把发布脚本的默认目标改回 `marketlab-web`。自定义域名可在新项目验收后再绑定。`deploy/legacy-redirect.js` 目前仍指向旧站，仅供更早入口在新站验收后做导航跳转；新站上线并验收后，可将该跳转目标改为 https://marketlab.pages.dev/ 。

新建的 Python 示例使用 QuantDash 官方 SDK（`from quantdash import QuantDash`）；运行环境仍保留 `from marketlab import Client` 与 `MARKETLAB_API_KEY` 兼容入口，供旧代码继续使用。上游认证协议和固定 API 域名保持不变。不修改腾讯云服务、DNS 或付费计划。

## 异动空间小工具

导航中的「异动空间」是同一主题下的小工具，不替代策略练习、AI + Python 或行情数据。按代码或名称查询沪深北 A 股的 3 日普通异动、10 日/30 日严重异常波动及同向次数估算，并给出指数累计持平假设下的 T+1 / T+2 参考价。规则口径移植自 MoveGauge 原 TypeScript 引擎；行情通过访问者自己的 QuantDash Key，经同源 `POST /api/market/http` 代理拉取前复权日线，源码中不写死密钥。结果是规则估算，不代表交易所认定，不是投资建议。
