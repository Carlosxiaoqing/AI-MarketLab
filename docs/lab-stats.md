# 量研台历史区间统计

旧版 D1 保留历史记录。自 `web-my5p1970` 上线后，主站操作通过 [Worker 日志](lab-live.md) 统计。这里的空白日期不能用来判断新版是否有访问。

在已安装项目依赖、使用 Node 24 和 Python 3.9 以上版本的管理员电脑上，从仓库根目录运行。需要本机 Wrangler 已获目标 D1 的读取权限。将示例库名替换为本机实际值。

```sh
python3 scripts/lab-stats.py --database '本机库名' -o "$HOME/lab-week.html"
python3 scripts/lab-stats.py --database '本机库名' --start 2026-04-01 --end 2026-04-30 -o "$HOME/lab-april.html"
```

默认统计北京时间今天及前六天，区间含首尾，按库中已有的 `day` 归日。脚本只向 D1 发送三条固定聚合查询，不取访问明细。未登录或缺权限时直接结束。打开本地 HTML，切换「每日」「渠道」「功能」。报告不会上传，没有登录保护。请放在私人目录，不要放进站点或提交。再次生成时换新文件名。

## 数据含义

- 区间独立浏览器取整个区间的 `COUNT(DISTINCT visitor)`。同一标识跨日或跨渠道只在总数中计一次。清理浏览器数据、不同设备、共享浏览器都会影响统计，不能据此确认实际人数。
- 量研台浏览只计 `view` 且功能为 `lab`。查询计 `query`。注册外跳只计 `signup`。一次点击可能同时留下 `click register`，不能叠加。日志无法验证注册和付款。
- 复盘事件计 `market-report` 的全部动作。功能明细排除 `show` 和 `view`。各天只列实际有记录的日期，空区间显示零和无记录提示。数据取决于上报和保留范围。

## 离线查看

可从管理员已整理的汇总 JSON 新建看板，不调用 Wrangler。下例是一个空区间的输入。

```json
{"start":"2026-04-01","end":"2026-04-02","daily":[],"sources":[["all",0,0,0,0]],"usage":[]}
```

三组列表支持按下表顺序写数组，或写同名键对象。只接受区间汇总，不能传入事件明细。请保留 `sources` 中按整个区间去重的 `all` 行。若更换日期，请重新聚合。

| 列表 | 列顺序 |
| --- | --- |
| daily | day, events, browsers, views, queries, signups_out, recap |
| sources | channel, browsers, views, signup_out, queries |
| usage | action, feature, actions, browsers |

```sh
python3 scripts/lab-stats.py --input "$HOME/aggregates.json" -o "$HOME/lab-local.html"
python3 -B -m unittest discover -s tests -p 'test_lab_stats.py' -v
```

测试使用内存 SQLite 合成样本和模拟的命令返回值，无需连接 Cloudflare。
