# 量研台 · MarketLab

[打开量研台](https://quantdash-marketlab.pages.dev/) · [API 调试](https://quantdash-marketlab.pages.dev/?template=api)

## [A 股每日复盘 · 完整教学样例](https://quantdash-marketlab.pages.dev/review/?utm_source=github)

在量研台首页或 AI 工具中点击「查看报告」即可阅读，无需注册或行情 Key。示例用 200 只虚构股票展示盘中走势、题材、事件、情绪、次日观察和逐股附录。查找「北栈智算」可跳到多处记录。下载独立 HTML 或 Markdown 后也可离线阅读。

[订阅每日收盘摘要](https://quantdash-marketlab.pages.dev/review/?utm_source=github#subscribe) · [三种渠道的配置截图](docs/recap-setup.md)

选择个人微信、企业微信或飞书，按页面提示填写接收凭据，选北京时间 15:10 至 23:59，输入收到的六位验证码即可。确认订阅后可点「2 分钟后试推」。关闭网页后仍会自动推送，在原浏览器可改时间、暂停、更换接收方或取消。无需运行命令或提交个人行情 Key。

默认发送上证、深证、创业板收盘点位、涨跌幅和沪深成交额。若管理员已发布当日正式复盘，则发送该报告的市场统计摘要。休市或无有效数据时跳过。想生成个人完整报告，可在 [AI 工具](https://quantdash-marketlab.pages.dev/?template=ai&utm_source=github) 安装 Skill，按个人权限取数。也保留[自管推送脚本](https://github.com/quantdash-net/quantdash-alerts/blob/main/RECAP.md)。

## 研究工具

首页点「研究工具」，也可从「小工具」进入。桌面左侧切换任务，手机使用顶部选择框。模板中心和研究工具共用固定尺寸弹窗，内容独立滚动。小工具按「行情与策略」「数据与接口」分组，本次复盘和最近查看在行情数据、异动空间详情页保留。以下链接可直接附在相关文章中。

| 入口 | 体验方式 |
| --- | --- |
| [AKShare 迁移](https://quantdash-marketlab.pages.dev/?tool=migration&case=cn) | 按[适配器矩阵](https://github.com/quantdash-net/quantdash-akshare-adapter/blob/main/docs/matrix.md)对照 A 股、5 分钟、ETF、港股和美股。仓库代码在本地运行，网页练习演示字段映射和时区转换，不安装 AKShare。 |
| [技术指标](https://quantdash-marketlab.pages.dev/?tool=indicators&case=MACD) | MACD、KDJ、RSI、BOLL、ATR，仅使用 pandas 和 NumPy，口径见各案例。 |
| [策略案例](https://quantdash-marketlab.pages.dev/?tool=cases&case=crossover) | [均线交叉](https://quantdash-marketlab.pages.dev/?tool=cases&case=crossover)、[最大回撤](https://quantdash-marketlab.pages.dev/?tool=cases&case=risk)、[放量观察](https://quantdash-marketlab.pages.dev/?tool=cases&case=surge)可单独分享。 |
| [股票筛选](https://quantdash-marketlab.pages.dev/?tool=screener) | 对最多 20 只同一市场的自选股快照按涨跌幅和最新价筛选。标的数量受个人权限限制。 |
| [数据导出](https://quantdash-marketlab.pages.dev/?tool=download) | 直接下载 CSV，或载入 Python 后运行并下载 Excel。 |
| [权限与额度](https://quantdash-marketlab.pages.dev/?tool=access) | 用一个标的验证所选接口。工具请求数含失败，刷新清零。账户实际用量以官网控制台为准，行情接口未提供账户余额。 |

未绑定 Key 可使用固定模拟样本。绑定后手动请求真实数据，失败不会用模拟结果替代。分享仅包含工具和预设编号。点击「载入」后需在 Python 工作台手动运行。技术指标用于教学，窗口较短时可能没有有效值。

## 入门实验

首页可直接运行 30 根合成日线的双均线实验，切换 10 / 20 日周期，或在手机底部操作栏载入 Python。进入[AI 工具](https://quantdash-marketlab.pages.dev/?template=ai)可查看 MCP 配置、选择 Skills、复制示例提问。

API 调试分为「模拟数据」和「真实查询」。模拟数据用固定样本展示表格和 JSON，不需要 Key。代码示例可编辑参数。真实查询需要个人 Key，点击「运行查询」才请求所选行情。查询前可核对市场、周期和套餐。K 线结果可载入 Python，手动运行，代码只带行情数值和查询信息，不带 Key。分享链接只保留模板选择。

K 线显示价格刻度、起止时间和选中蜡烛的开高低收。支持悬停、触摸和方向键。表格首列是北京时间（YYYY-MM-DD HH:mm:ss），第二列保留毫秒时间戳。JSON 保持接口原值。

浏览器首次运行 Python 才请求基础文件（约 23 MB），包括 pandas、NumPy、QuantDash SDK、requests、httpx 与 openpyxl。可在「运行环境与依赖」分别勾选 Matplotlib、SciPy、scikit-learn 和 statsmodels。后两者自动加载 SciPy。文件可缓存，每次运行仍会初始化独立环境。暂不支持自行从 PyPI 安装包，TA-Lib 未预装。

React + TypeScript 行情与策略教学网站，Express 提供生产静态页面、受控行情代理、邀请账户和 Python 任务 API。试运行目标是 20 人在线浏览、2 个 Python 任务并发，实际容量需在目标服务器验收。

Cloudflare Pages 使用访问者设备运行 Pyodide，支持 pandas、Excel、Requests 和 QuantDash SDK。真实行情使用个人 Key，浏览器刷新后清除。部署说明见 [DEPLOYMENT.md](DEPLOYMENT.md)。

通过顶部「模板中心」打开双均线、回撤、成交量、收益、策略和 Excel 六个免 Key 练习，载入后手动运行。API 调试支持历史 K 线与快照、列表、图表、JSON、Python、curl 和 Node.js 示例。实际查询消耗个人额度。
API 调试收到 403 时，页面会标出受限标的与查询类型，可查看套餐权限或切换到免 Key 双均线练习。实际市场和周期以个人套餐为准。

分享链接只带内置模板名，不传持仓、代码、密钥或运行结果。编辑代码和载入外部策略后默认关闭 Key 读取，需逐次明确授权。只运行可信代码。

文章链接格式 /?template=average&utm_source=csdn。模板选项 average、drawdown、volume、returns、strategy、export、api。主站、模板、AI 工具和复盘页只上报预设动作与来源标签，支持 DNT、GPC 和手动关闭统计。[管理后台](https://quantdash-marketlab.pages.dev/admin/) 展示访问、功能操作、订阅、投递结果及来源统计，详见[托管服务说明](docs/hosted-recap.md)。注册页使用 utm_content 保留文章渠道、utm_campaign 记录模板，开启 DNT 时不带跟踪参数。该信号不能验证开户或支付。详见 scripts/check-studio.mjs 和部署手册。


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

## 自建 Linux 运行服务（独立于 Pages 在线版）

完整步骤、运行额度、隔离边界、账户管理及回滚见 [DEPLOYMENT.md](DEPLOYMENT.md)。compose.yaml 提供 HTTPS 入口、web、worker；Python 镜像从 Python 3.12/Linux amd64 的带哈希 requirements.lock 构建。生产环境必须有 gVisor runsc，缺失时拒绝运行代码。

页面可公开浏览，在线运行须登录邀请账户。运行任务由独立沙盒执行：全站 2 个运行、最多 20 个等待，每账户 1 个未完成任务，等待 60 秒、运行 180 秒超时。关闭页面后可登录并恢复查看未完成任务，或取消任务。

邀请账户由你作为网站管理员创建，无需向腾讯云或其他平台申请，也没有公开注册入口。本机测试时在项目目录运行 `npm run user -- add testuser`，终端会显示生成的密码（仅显示一次），用它登录页面即可；`npm run user -- list` 可查看已有账号。再次添加同名账号会重置密码并使旧会话失效。账号仅在对应环境生效，部署后应按 DEPLOYMENT.md 在服务器上创建朋友使用的账号。登录不会自动配置 Python worker，在线执行仍需连接 Linux 隔离运行服务。

用户输入的行情 API Key 仅存在页面内存中，刷新或退出运行账户后清除。每次运行通过独立输入传给该任务，不写入生成的示例代码或应用日志。Python 可以读取它，因此用户仍需确认代码用途。只开放同步 SDK/httpx 和 requests 的指定 QuantDash 行情读取接口，其他网络请求会被拒绝。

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

量研台的生产项目为 `quantdash-marketlab`，发布和模板分享统一使用 https://quantdash-marketlab.pages.dev/ 。

保留旧站项目 `marketlab-web`，不要覆盖。部署步骤见 [DEPLOYMENT.md](DEPLOYMENT.md)。

新建的 Python 示例使用 QuantDash 官方 SDK（`from quantdash import QuantDash`）；运行环境仍保留 `from marketlab import Client` 与 `MARKETLAB_API_KEY` 兼容入口，供旧代码继续使用。上游认证协议和固定 API 域名保持不变。不修改腾讯云服务、DNS 或付费计划。

## 异动空间小工具

导航中的「异动空间」是同一主题下的小工具，不替代策略练习、AI + Python 或行情数据。按代码或名称查询沪深北 A 股的 3 日普通异动、10 日/30 日严重异常波动及同向次数估算，并给出指数累计持平假设下的 T+1 / T+2 参考价。规则口径移植自 MoveGauge 原 TypeScript 引擎；行情通过访问者自己的 QuantDash Key，经同源 `POST /api/market/http` 代理拉取前复权日线，源码中不写死密钥。结果是规则估算，不代表交易所认定，不是投资建议。

## AI 工具安装入口

12 项研究任务按技能名显示腾讯 SkillHub 和 ClawHub 的已公开入口。[公开版本清单](https://github.com/quantdash-net/quantdash-skills/blob/main/channels.json) 每小时核验，Pages 服务缓存 5 分钟，读取失败时使用最近一次成功清单或构建时快照。无须行情 Key。
