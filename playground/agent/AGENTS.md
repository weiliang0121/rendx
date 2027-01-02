# Agent Playground 维护指南

从[示例入口](../../docs/playground.md#agent-对话)复现操作，按[请求和更新规则](../../maintenance/agent/runtime.md)核对发给模型的内容、宿主计算和页面状态。下文的命令从仓库根目录运行，省略目录的源文件位于 `playground/agent/src/`。

## 先选验证方式

- **离线评测。** 首次启动开发服务或单跑评测前执行 `pnpm build:agent`。修改 Runtime、chart-plugin 及其依赖后重新构建并重启服务。`pnpm agent:check` 会先构建，再逐项执行离线入口。离线结果只验证宿主和判分。
- **单元和浏览器回归。** 用 `pnpm test playground/shared/tests/agent-*.test.ts` 核对协议和数据处理，使用 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-*.pixel.test.ts` 检查页面。启动本地开发站后，`pnpm eval:browser` 在 Chromium 中用预设回复复核交互与恢复。
- **模型实测。** 修改服务端工具后重启开发服务。先加 `--live --plan` 确认调用上限，再用 `--live` 消耗模型额度。改题或改判分前阅读[评测与失败归因](../../maintenance/agent/eval.md)。`holdout` 与 `transfer` 单独验收。原始回放和读者记录只保存在 `.local/`。

## 维护评测与回归基线

| 入口                                                             | 边界与验证                                                                                                                                                     |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [suite.ts](../../bench/agent-visualization/suite.ts)             | 专项共用本机地址校验、请求、用量、耗时、退出码和指纹。HTTP 422 交给题集判分。缺少用量时整批总数为 `null`。离线与 `--live --plan` 都不能发请求。                |
| [level-suite.ts](../../bench/agent-visualization/level-suite.ts) | 单轮题由各入口提供预设回复和判分，按题目首次出现的层级顺序汇总。计时包含请求与宿主判分。绑定的两套字段交替执行，分组报告用量。                                 |
| [chain-suite.ts](../../bench/agent-visualization/chain-suite.ts) | 每条追问链独立初始化。合法计划选错字段也要更新实际上下文，标准答案只能用于判分。按请求计时。读表和构成保留已中断的批次，关系、小时和时段在服务中断时直接停止。 |
| [check-agent.mjs](../../scripts/check-agent.mjs)                 | 逐项运行默认离线入口。[报告检查](../../scripts/quality/agent.mjs)核对完成情况、分组与布局。对话的流式评测、读者记录和几何实验各自保留独立口径。                |

改执行器时运行 `pnpm test playground/shared/tests/agent-*-eval.test.ts playground/shared/tests/agent-*suite.test.ts` 和 `pnpm agent:check`。改检查脚本时另跑 `pnpm quality:test`。先对照调用计划和报告，再决定是否[更新离线基线](../../maintenance/agent/eval.md#核对离线回归基线)。历史模型实测的指纹、用量、失败记录和结论保持原样。

## 自由绘图和会话

[main.ts](./src/main.ts) 组装对话历史。开发站通过 [model.ts](./src/model.ts) 探测模型。静态站仅运行预设示例和本地会话。专项页直接引用模型探测，避免带入自由绘图的会话依赖。修改入口后用 `pnpm site:check` 检查自由绘图与读表分析的首屏体积。

[resolve-chart.ts](./src/resolve-chart.ts) 和 [diagram-spec.ts](./src/diagram-spec.ts) 校验绘图动作。[session.ts](./src/session.ts) 校验存档，[replay.ts](./src/replay.ts) 映射会话事件。恢复和回放按实时对话的顺序与规则重建状态。

- 普通对话保留近期消息。门店查询只用本轮问题，问答留在本地会话，不能改写普通对话的模型历史。选中查询结果图后通过 `view` 传递图和选区。模拟数据在 `dataset.ts` 按版本生成。
- 自定义图裁剪、只读计算和数据变换共用 [scopedSeries](./src/protocol.ts)。先核对分类，再按原表下标同步裁剪每个系列。检查乱序、重复、越界和空选区。排序、筛选等后续操作由具体工具处理。
- 流式演示用 `live-*.ts` 处理续传。多视图联动和销毁见 `views.ts`。修改图号、焦点或版本时核对 [Runtime 约定](../../packages/runtime/AGENTS.md)。

| 修改范围   | 验证命令                                                                              | 关注点                                                    |
| ---------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 对话和纠错 | `pnpm eval:agent`、`pnpm eval:agent --suite complex`                                  | 基础题追加 `--inject-errors --repair` 检查单次纠错        |
| 选图策略   | `pnpm eval:agent --suite decision --compare skill --skills compact,routed,examples`   | 加 `--context fixed` 固定多轮上文                         |
| 读图计算   | `pnpm eval:agent --suite calculations --compare calculate`                            | 选区与读数                                                |
| 数据变换   | `pnpm eval:agent --suite transforms --context fixed --compare transform`              | 生成数据、原图保留与会话复算                              |
| 按 ID 引用 | `pnpm eval:agent --suite references --transform --context fixed --compare references` | 对照名称与 ID 两种协议，换成 `--suite scale` 核对行列规模 |
| 门店查询   | `pnpm eval:agent --suite dataset --context fixed --compare dataset`                   | 对照全量与字段输入，核对聚合、排序、澄清和会话复算        |

## 专项追问和换表

1. **选择工具。** [server/plugin.ts](./server/plugin.ts) 按路径选择处理函数。[server/specialist.ts](./server/specialist.ts) 共用模型调用、用量和错误处理，只接收本轮声明的工具。提示词、可见字段和合法计划由各工具定义。自由绘图的流式对话与纠错走独立流程。
2. **构造请求。** 各 `*-transport.ts` 按工具允许的字段重建请求。[specialist-transport.ts](./src/specialist-transport.ts) 负责发送和取消检查。[table-transport.ts](./src/table-transport.ts) 校验读表、关系和构成的请求与回复。禁止随表结构附带原始记录或分组取值。改动后核对 `agent-specialist-*.test.ts` 和对应工具测试。
3. **处理追问。** [plan-prompt.ts](./src/plan-prompt.ts) 管理提交、停止、澄清和错误。编辑问题、换表、手动选择或离开页面时取消旧请求。迟到的计划不能改动视图。先应用计划，成功后再显示完成提示。
4. **替换视图。** [table-source.ts](./src/table-source.ts) 管理关系与构成页各自的示例和唯一一份本地表。[table-text.ts](./src/table-text.ts) 解析单行 CSV 记录和制表符分隔文本。[figure-svg.ts](./src/figure-svg.ts) 只解析本地绘图输出。成组图形全部预绘成功后再替换数据和控件。检查失败保留、重试、窄屏和 SVG 导出。

### 读表分析和专项图形

- [读表分析](../../maintenance/agent/analysis.md) 由 `/agent/?mode=analysis` 按需加载。`analysis-transport.ts` 校验输入，`analysis.ts` 按原表下标截取连续区间，`analysis-session.ts` 用 Runtime 保存计划和区间。预绘失败要保留问题草稿、旧图与历史。运行 `pnpm eval:analysis` 和 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-analysis.pixel.test.ts pixel/agent-page.pixel.test.ts`。改动共享解析或趋势解读时同时检查专项入口。
- [散点图](../../maintenance/agent/runtime.md#比较两个数值字段) 从 `insight.html?view=relation` 加载。`relation-table.ts` 保留列号和缺测，`relation-stats.ts` 只计算已配对的点。`relation-transport.ts` 和 `server/relation.ts` 只接收字段说明、当前计划和问题。用 `pnpm eval:relation` 检查方向、拟合和偏差落点。`relationView()` 决定页面与导出核对哪条记录。
- [构成图](../../maintenance/agent/runtime.md#比较分项构成) 从 `insight.html?view=composition` 加载。`/composition` 只接收分项名、期数、当前选择和问题。`composition-stats.ts` 核对分母、并列和完整自然周，`composition.ts` 计算焦点。用 `pnpm eval:composition` 核对结果，热力图失败时双环和读数也应保留。修改共用导入或绘图逻辑时运行 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-relation.pixel.test.ts pixel/agent-composition.pixel.test.ts`，覆盖粘贴、换轴和换表。
- [小时箱线图](../../maintenance/agent/runtime.md#按小时追问箱线图) 使用独立冷库模拟表。`hourly-calendar.ts` 提供版本和日期，`hourly-data.ts` 生成观测并调用 `boxStats`。修改日期或生成规则要更新版本。`hourly-answer.ts` 保留实际焦点，`hourly-figure.ts` 复用图表标度。用 `pnpm eval:hourly` 和 `pixel/agent-hourly.pixel.test.ts` 验证追问、离群时间和标注。
- [时段标注](../../maintenance/agent/runtime.md#在不同图形中标注同一段读数) 由 `patterns.ts` 识别连续区间，`hourly-pattern.ts` 关联小时和原始测量，`pattern-figure.ts` 绘制三种明细，`hourly-review.ts` 同步日期和标注。修改 `read_hourly` 时同时运行 `pnpm eval:patterns` 和 `pnpm eval:hourly`，检查限定方向、换图、日期切换与追问选区。

### 字段绑定、解读与回答

- `binding.ts` 校验图形与数据绑定，`binding-samples.ts` 保存示例，`visual.ts` 定位重点，`chart-focus.ts` 为页面和静态 SVG 生成标注。`server/binding.ts` 只接收字段说明和本轮问题。保持绑定与门店查询、读图计算、数据变换相互独立。运行 `pnpm eval:binding`、`pnpm eval:visual` 和 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-binding.pixel.test.ts pixel/agent-chart-focus.pixel.test.ts`。
- `/insight` 只接收字段说明和问题。`insight.ts` 校验计划，`insight-reading.ts` 按 `reading` 计算比较结果，`insight-timeline.ts` 从原表选取转折和连续区间，`insight-figure.ts` 按实际读法生成标注、对照图和 SVG。目标值只在页面设置，模型不能指定数值、位置或结论。用 `pnpm eval:narrative` 检查区间、转折和澄清，`pnpm eval:insight` 检查比较方式、两端位置和差值。用 `pnpm eval:insight --live --repeat 2 --plan` 预览实测上限。另跑 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-insight.pixel.test.ts pixel/agent-chart*.pixel.test.ts`，核对并列、重合点、负值、窄屏和 SVG。
- [按需回答](../../docs/playground.md#按需回答)与多图回答共用 `brief.html`。`presentation-transport.ts` 校验计划，`presentation.ts` 按字段计算，`presentation-view.ts` 与 `presentation-figure.ts` 分别显示和导出。用 `pnpm eval:presentation` 检查读数依据、字段顺序、多画或少画、标注范围和澄清。浏览器覆盖从数字展开和收起图表、移除旧选区与迟到的回复。
- [多图回答](../../maintenance/playground.md#多图回答)由 `brief.ts` 从同一份绑定计划生成。保留主图行序，按主图实际横坐标绘制副图。用 `pnpm eval:brief` 核对原值、差值方向、首期留空、重点和关键数字，用 `pnpm test:pixel pixel/agent-brief*.pixel.test.ts` 检查联动与导出。实测前查看[多图回答实测](../../maintenance/agent/eval.md#多图回答实测)。
- [按需标注](../../maintenance/agent/runtime.md#按需标注)由 `brief-page.ts` 在 `mode=density` 时加载。`density.ts` 按宿主解读和图宽选择标签、逐期方向与局部图，`density-page.ts` 处理交互。屏幕和 SVG 使用同一份决定。用 `pnpm eval:density`、`pnpm eval:presentation` 和 `pixel/agent-brief.pixel.test.ts` 核对。保留普通按需回答和第 2 版读图实验的默认行为。

## 读者实验

[读图实验](../../maintenance/agent/eval.md#读图实验)使用固定题目，独立于模型评测。`reading-tasks.ts` 定义原表、选项和答案。`chart-focus.ts` 负责点位与标签，`comparison-data.ts` 和 `chart-comparison.ts` 计算并标出相邻变化或两列的严格大小关系，`reading-stats.ts` 从视图生成短标注。`reading-order.ts` 分配呈现方式，`reading-results.ts` 校验完整记录并重新判分。用 `pnpm eval:reading` 核对 6 组、9 题与 27 种呈现，另跑 `agent-reading-*.test.ts` 和 `agent-reading-*.pixel.test.ts`。改题目、分组、呈现或判分时核对 `READING_VERSION` 和题库指纹，影响可比性时升级版本。自动作答仅验证流程，不计入读者结果。

[标注布局实验](../../maintenance/agent/eval.md#标注布局实验)独立于正式读图实验。`local-window.ts` 从原表截取局部窗口，保留全图计算的重点。`annotation-render.ts` 从主图标度读取点、线段和柱身，`annotation-layout.ts` 联合安排最多三个标签。用 `pnpm eval:annotations` 核对遮挡、越界和外置高度，用 `pixel/agent-annotations.pixel.test.ts` 检查缩放、键盘操作与外置标签。几何统计不能代替读者成绩。
