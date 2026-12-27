# 量研台本地管理看板

想直接打开实时视图，请参阅[一条命令启动](lab-live.md)。

管理员可在本机查看模板使用、每日复盘和接口限流。Cloudflare 账号控制读取日志的权限。脚本不登录、不启动 Web 服务，也不向 Pages 部署报表。生成的 HTML 不另设登录，任何拿到副本的人都能看到汇总。请把文件保存在私人目录，勿提交、上传到公开站点或放进 `public/`。

## 用已有日志生成一份报告

在项目根目录用 Python 3.9 或更新版本运行，只依赖标准库。把输入路径替换为已获得授权的 Cloudflare JSONL 导出文件。输出必须是新文件。

```sh
python3 scripts/lab-dashboard.py "$HOME/pages.jsonl" -o "$HOME/lab-dashboard.html"
```

用浏览器打开本地 HTML。选择北京时间的日期、模板和来源，顶部操作次数和下方明细会一起变化。比如选「每日复盘」和「GitHub」，再切到「按日期」，就能查看每个有记录的日期内，打开、阅读到篇末和生成推送配置的次数。点「重置筛选」恢复全部数据。只想读标准输入时，把输入路径换成 `-`。

## 持续查看生产部署的新事件

在已登录 Wrangler 且有该项目日志权限的管理员终端中运行。使用仓库安装的 Wrangler，从第一条命令的结果中选择当前成功上线的生产部署，把第二行的示例值替换成它的 `Id`。不要把账号凭据写进命令。管道模式需要显式指定部署 ID。

```sh
./node_modules/.bin/wrangler pages deployment list --project-name quantdash-marketlab --environment production
DEPLOYMENT_ID='替换为当前生产部署ID'
./node_modules/.bin/wrangler pages deployment tail "$DEPLOYMENT_ID" --project-name quantdash-marketlab --environment production --format json |
  python3 scripts/lab-dashboard.py - --live 30 -o "$HOME/lab-live.html"
```

不要把管道改为输出原始日志到终端或可共享文件。收到第一条有效记录后打开 `lab-live.html`。脚本仅把本次会话的汇总写入文件，有新计数时每 30 秒更新一次。通过本地文件方式打开的页面每 30 秒重新读取这份文件。浏览器允许时保留筛选条件。脚本遇到文件被其他程序修改会停止更新。

按 Ctrl+C 或结束输入时，脚本保存最后一份汇总并停用自动刷新。再次启动请指定新文件名。换部署后需选择新的部署 ID。实时查看仅反映本次接入后收到的记录，不会回填此前历史。

## 数字怎么读

| 范围 | 统计内容 | 使用边界 |
| --- | --- | --- |
| 量研台主站 | 应用载入、顶部获取 Key 外跳 | 包括通过模板深链打开的主站。直接访问独立复盘页只计入每日复盘。 |
| 常规模板与研究工具 | 打开、载入、运行成功、查询成功、注册外跳 | 每个动作独立计数。同一人可以重复操作。 |
| AI 工具 | 打开、点击安装、注册外跳 | 点击安装命令不代表安装成功。 |
| 每日复盘 | 打开、阅读到篇末、点击下载、点击安装、生成推送配置、注册外跳 | 到达篇末无法证明完整阅读。生成配置不能证明任务已执行。 |
| 服务请求 | 入口与上游各组的请求数、HTTP 错误数、其中 HTTP 429 次数 | 仅受日期筛选影响。入口汇总包含事件上报、诊断和健康检查，不叠加上游请求。静态页面访问不在其中。 |

分组按 [Worker 接受的事件](../deploy/cloudflare-preview.ts) 和 [请求汇总](../deploy/operational-metrics.ts) 计算。只接收约定的操作、模板、来源组合及已知请求组。来源 `direct` 包含直接访问和无法识别的渠道。点击注册无法确认开户或付费。事件会受浏览器隐私设置、日志采样、重复导入和内部测试影响，不能据此计算独立访客或认定业务转化。

请求行只统计 `request_summary`，不叠加 `request_error` 抽样记录。每个 Worker 实例独立汇总，窗口有可能未上报。按上报时间归日，跨午夜的窗口不会被人为拆分。日期缺失或时区不明确时单列「日期未知」，不会补齐缺失日期。全无可用记录时不生成文件。

输入支持一行一个 JSON 对象、Wrangler 缩进 JSON、`logs[].message[0]` 里的 JSON 字符串。读取带时区的 ISO 时间或 Unix 秒、毫秒。单条记录上限为 2 MiB，损坏、超限和未识别的记录跳过。页面只含日期、预设标签和计数，不写入原始日志、用户、密钥、代码、IP、请求地址或本机路径。

## 离线验收

```sh
python3 -B -m unittest discover -s tests -p 'test_lab_dashboard.py' -v
```

单测使用临时目录和合成输入，覆盖跨日、无时间戳、白名单、隐私、限流计数、标准输入、持续刷新以及文件保护。手动检查时可只用合成事件。

```sh
printf '%s\n' '{"lab":"open.review.github"}' '{"lab":"read.review.github"}' '{"lab":"install.ai.blog"}' |
  python3 scripts/lab-dashboard.py - -o "$HOME/lab-example.html"
```

示例应在「日期未知」下显示三次操作。选「每日复盘」及「研究博客」应无匹配记录，点重置后恢复三次操作。键盘移到明细的「按模板」后，用方向键移动焦点，按 Enter 或空格确认切换，筛选条件不变。焦点与激活分离参考 [W04 · Radix Tabs 手动激活](https://github.com/radix-ui/primitives/blob/ec476796b2129e7f0de36c0cebcb8ca45b9c11f7/packages/react/tabs/src/tabs.tsx#L186-L208)。
