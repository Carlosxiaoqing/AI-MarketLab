# 量研台工作区与交互验收

## 首次体验

用户可以直接在首页比较 5 日均线与 10 日或 20 日均线，点击图表或用方向键逐日读数。在「查看 Python」中核对同一窗口的公式。「换成真实行情」沿用个人 Key 的查询流程。模拟报告可以在首页或 AI 工具打开，始终标明数据性质。

桌面端让图表占据主要空间，复盘与常用工具放在右侧。窄屏按图表、复盘、工具、策略顺序阅读。策略卡片的净值曲线、收益率和详情共用教学回测引擎。原理、风险、交易统计和时间范围在卡片内展开。白色面板以浅灰细线分隔，蓝色用于选中项、主要操作和图表主线。策略卡的净值曲线使用统一色，收益率保留正负号。报价和 K 线仍按市场约定显示涨跌颜色。

## 交互依据

选型参考 [ui-design-foundation](https://github.com/Carlosxiaoqing/ui-design-foundation/tree/e7929d1e3dd456e12088069850480c58a21cf6f4)。使用现有 React、原生 dialog、SVG 和 CSS 实现。

- [W04 手动激活](https://github.com/Carlosxiaoqing/ui-design-foundation/blob/main/patterns/cards/manual-report-tabs.md) 与 [Radix Tabs](https://github.com/radix-ui/primitives/blob/ec476796b2129e7f0de36c0cebcb8ca45b9c11f7/packages/react/tabs/src/tabs.tsx#L186-L208) 说明了焦点和选中状态的关系。导航和模板分区用左右键、Home、End 移动焦点，按 Enter 或空格确认，避免键盘浏览时误触行情加载。
- [W02 焦点归还](https://github.com/Carlosxiaoqing/ui-design-foundation/blob/main/patterns/cards/dialog-focus-return.md)、[Radix Dialog](https://github.com/radix-ui/primitives/blob/ec476796b2129e7f0de36c0cebcb8ca45b9c11f7/packages/react/dialog/src/dialog.tsx#L515-L541) 与 [I05 模态窗口](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) 用于检查搜索、指南和 Key 弹窗。Esc 关闭当前层。筛选时打开 Key 设置，返回后应保留条件及触发按钮焦点。
- [W03 命令菜单](https://github.com/Carlosxiaoqing/ui-design-foundation/blob/main/patterns/cards/command-menu-back.md) 和 [cmdk 实例](https://github.com/dip/cmdk/blob/dd2250ed608443e8f32bafc5fa2d1d07a3746aa3/README.md#L289-L333) 提供了分层返回的参考。本应用只需单层搜索，按 ⌘K 或 Ctrl+K 打开，用上下键选择、Enter 确认。输入区保留编辑快捷键。搜索词在浏览器内匹配。

## 本机回归

先执行 `npm run build:cloudflare` 与 `npm run test:cloudflare-artifacts`。在一个终端运行 `npx wrangler pages dev dist-cloudflare --ip 127.0.0.1 --port 8788`，再逐条运行下列脚本。设定 `SHOTS` 可保存工作区和复盘截图。若浏览器测试共用预览进程，集中上报测试事件可能触发本机限流，可在下一统计窗口独立复测。

| 命令 | 验收内容 |
| --- | --- |
| `node scripts/check-workspace.mjs` | 1280、960、390、320 像素布局，均线与 K 线切换，逐日读数，空搜索，导航，焦点，嵌套弹窗，未绑定 Key 的行情页 |
| `node scripts/check-strategy-ui.mjs` | 五个策略的卡片和明细逐个比对，载入 Python，模拟已连接的行情 |
| `node scripts/check-review.mjs` | 17 节、查股、原文下载、配置命令、统计与退出偏好 |
| `node scripts/check-studio.mjs` | 模板、分享、AI 工具、模拟查询、授权和浏览器运行 |
| `node scripts/check-research.mjs` | 研究工具深链、筛选、导出、查询失败与事件 |

生产站支持[网页配置定时推送](hosted-recap.md)，另保留自管命令。验收使用模拟渠道和行情。
