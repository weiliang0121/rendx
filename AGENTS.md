# Rendx 仓库维护指南

Rendx 以场景图组织 2D 绘制、动画和交互，支持 Canvas 2D 和 SVG。先读目标包的 `AGENTS.md`，再从 `src/main.ts` 核对公开导出、实现和测试。产品用法见 [README](./README.md#阅读路线)，阶段进度见[路线图](./docs/roadmap.md)。Node.js 下限和 pnpm 版本以根 `package.json` 为准。

## 从改动定位代码

| 任务                               | 实现与回归入口                                                                                                                                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 节点、图层、坐标、帧和插件生命周期 | [engine](./packages/engine/AGENTS.md) 的 `core/`、`scene/`、`events/`、`transforms/` 和 `app.ts`                                                                                                                                                                                 |
| 图形、几何与绘制                   | [core](./packages/core/AGENTS.md) 定义共享契约，[shape](./packages/shape/AGENTS.md) 生成路径，[path](./packages/path/AGENTS.md) 与 [bounding](./packages/bounding/AGENTS.md) 计算边界，[canvas](./packages/canvas/AGENTS.md) 与 [svg](./packages/svg/AGENTS.md) 执行绘制         |
| 图编辑器                           | [graph-plugin](./packages/graph-plugin/AGENTS.md) 管理元素与依赖，手势和历史由相应插件实现。集成示例在 [Playground](./docs/graph-editor.md)                                                                                                                                      |
| 图表与 Agent 请求                  | [chart-plugin](./packages/chart-plugin/AGENTS.md) 的 `spec/`、`guide/`、`mark/`、`interaction/` 和 `static/`                                                                                                                                                                     |
| 多图状态、回放、视图与计算         | [runtime](./packages/runtime/AGENTS.md) 在浏览器和 Node.js 中维护图号、焦点和版本。`createSeriesDataset()` 绑定宿主提供的版本化结果表，`calculateSeries()` 只处理宿主选定的数据。`playground/agent/src/replay.ts` 映射会话事件，`views.ts` 演示多视图联动和销毁。                |
| Agent 对话、流式演示与离线报告     | `playground/agent/src/` 中的 `resolve-chart.ts` 和 `diagram-spec.ts` 校验绘图动作，`session.ts` 校验存档，`live-*.ts` 处理续传。`examples/capix/` 使用独立锁文件，按[离线报告](./docs/playground.md#用-capix-生成离线报告)安装依赖后运行 `node --test examples/capix/*.test.mjs` |
| 表格小图与 Mermaid 配图            | [mini-chart](./packages/mini-chart/AGENTS.md) 直接使用 SVG 后端，[diagram](./packages/diagram/AGENTS.md) 从 Mermaid 构建场景                                                                                                                                                     |
| 行为、像素和性能                   | `packages/*/tests/` 验证包契约，`pixel/` 在 Chromium、Firefox 和 WebKit 中验证绘制与交互，`bench/` 比较空后端和真实后端                                                                                                                                                          |
| 文档、示例与交付                   | `docs/`、`playground/`、`scripts/quality/` 和 `scripts/release/`。分支与 PR 见[贡献说明](./CONTRIBUTING.md)，正式发布见 [npm 发布](./docs/guide/publishing.md)                                                                                                                   |

## 保持模块边界

- 跨包依赖使用 `@weiliang0121/rendx-<name>`，在消费方的 `package.json` 声明 `workspace:^`。按清单核对依赖方向，保持依赖无环。
- 包入口使用命名导出和 `import type`。公开选项优先用 `interface`。TypeScript 开启 strict，tsup 以 ES2020 为目标，仓内包外部化，产出 ESM、CJS 和对应声明。
- 类用 PascalCase，函数用 camelCase，工厂以 `create` 开头，常量用 UPPER_SNAKE_CASE。私有字段用 `#`。逐节点逐帧访问的热字段可用 TypeScript `private _x`，避免 ES2020 产物中的 WeakMap 查找。
- 矩阵和向量运算复用 gl-matrix。引入 DOM、`OffscreenCanvas`、`Path2D` 或 rAF 时检查运行环境。图表 SVG 字符串导出和 Mermaid 场景构建须保留 Node.js 路径。

## 改动时核对的行为

### 引擎与渲染器

- 几何变化通过 `shape.from()` 或 `shape.options()` 更新，样式走 `attrs`。核对 `dirty`、`needUpdate`、世界矩阵传播、路径缓存、包围盒和拾取范围。
- `Scene.add(child)` 追加到默认层。指定插入位置用 `Layer.add(child, index)` 或 `Group.add(child, index)`。`App.render()` 同步绘制脏层，`App.advance(time)` 推进帧。动画测试直接提供时间戳。
- `lazyLayers`、空间索引、Canvas 局部重绘和系列采样均按需启用。检查默认路径和优化路径。统计已创建的渲染器用 `layer.hasRenderer`，读取 `renderer` 会触发创建。

### 插件与交互

- 用 `InteractionManager` 协调 `pointer-exclusive`。优先级从高到低为 chart 刷选 25、connect 15、drag 10、selection 5、zoom 平移 0。用 `isSecondaryTouch()` 过滤次触点，`matchesPointer()` 匹配移动事件，`bindPointerEnd()` 监听松手、取消、失焦与抢占。结束或释放时清理预览、订阅和锁。
- 能力通过 `queryTraits()` 查询，保留选择插件对声明状态的兼容读取。可选插件通过 `app.getPlugin()` 探测。`Plugin.state` 声明状态键，读未声明键返回 `undefined`，写未声明键抛错。
- `app.use()` 获取插件声明层。`app.clear()` 后由插件管理自己的节点引用。恢复前用 `beforeRestore()` 结束旧手势，恢复后用 `afterRestore()` 按稳定 ID 重新绑定跨插件引用。
- 每张图表声明五个逻辑层，实际层级受已有索引影响。具名实例用 `chart.layerNames` 查找层。修改请求字段时同步核对 JSON Schema、解析、编译、交互预览和静态导出。

## 选择验证范围

| 修改范围                    | 验证入口                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 源码与契约                  | `pnpm lint`、`pnpm typecheck`、`pnpm test`                                                                                |
| 后端、包围盒、命中或可见性  | 再运行 `pnpm test:pixel`。跨浏览器用 `RENDX_BROWSER=all pnpm test:pixel`，安装命令见[合并前检查](./docs/guide/quality.md) |
| 文档、可运行示例或包 README | `pnpm build`、`pnpm docs:check`、`pnpm format:check`。只改站点时可用 `pnpm --filter rendx-docs build`                     |
| Playground 消费方           | 构建后运行 `pnpm --filter rendx-playground typecheck`                                                                     |
| 公开 API、包体积或性能      | `pnpm quality:check --ref origin/main`。修改检查脚本后运行 `pnpm quality:test`                                            |
| 发布包与流程                | `pnpm release:check` 验证打包、隔离安装和两种模块入口。发布脚本用 `node --test scripts/release/*.test.mjs`                |

单元测试、像素测试和根类型检查解析到源码。Playground 的独立类型检查与文档示例检查读取 `dist` 声明。开发命令见[本地开发](./docs/guide/development.md)。

首次启动 Agent 服务或运行评测前，执行 `pnpm build:agent` 构建 Runtime、chart-plugin 及其依赖。修改这些包后重新构建并重启服务。`pnpm agent:check` 会先构建，再用 Node.js 逐项运行离线评测，浏览器复核独立运行。

读图计算用 `pnpm eval:agent --suite calculations --compare calculate` 核对。数据变换用 `pnpm eval:agent --suite transforms --context fixed --compare transform` 对照普通绘图，核对生成数据、保留原图及会话复算。用 `pnpm eval:agent --suite references --transform --context fixed --compare references` 检查名称和 ID 两种协议，换成 `--suite scale` 核对行列规模。门店模拟数据由 `playground/agent/src/dataset.ts` 按版本生成，查询只用本轮问题。运行 `pnpm eval:agent --suite dataset --context fixed --compare dataset` 对照全量与字段输入，核对聚合、排序、澄清与会话复算。修改服务端工具后重启本地开发服务，再跑真实评测。

字段绑定用 `pnpm eval:binding` 离线核对，视觉表达用 `pnpm eval:visual`，`--live --plan` 预览模型调用上限。`playground/agent/src/binding.ts` 校验图形与数据绑定，`binding-samples.ts` 保存示例，`visual.ts` 定位要突出的数据点，`chart-focus.ts` 为浏览器和静态 SVG 生成标注。`server/binding.ts` 只接收字段说明与本轮问题。保持绑定与门店查询、读图计算、数据变换相互独立。改动后运行 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-binding.pixel.test.ts pixel/agent-chart-focus.pixel.test.ts`。

图表解读见 `playground/agent/src/insight.ts`，`insight-figure.ts` 生成对照图和完整 SVG。仅向 `/insight` 提交字段说明和问题，比较方式由 `reading` 指定。`insight-timeline.ts` 从原表选取转折和连续区间。目标值只在页面设置，不能由模型指定数值、位置或结论。用 `pnpm eval:narrative` 核对区间、转折和澄清。用 `pnpm eval:insight` 核对比较方式、两端位置和差值，`pnpm eval:insight --live --repeat 2 --plan` 预览上限。另跑 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-insight.pixel.test.ts pixel/agent-chart*.pixel.test.ts`，检查并列、重合点、负值、窄屏和 SVG。

[按需回答](./docs/playground.md#按需回答)与多图回答共用 `brief.html`。`presentation-transport.ts` 校验计划，`presentation.ts` 按字段计算，`presentation-view.ts` 与 `presentation-figure.ts` 分别显示和导出。改动时运行 `pnpm eval:presentation`，核对读数依据、字段顺序、多画或少画、标注范围和澄清。浏览器测试覆盖从数字展开和收起图表、移除旧选区与迟到的模型回复。

[读图实验](./docs/agent/eval.md#读图实验)使用固定题目，独立于模型评测。`reading-tasks.ts` 定义原表、选项和答案。`chart-focus.ts` 负责点位与标签，`comparison-data.ts` 和 `chart-comparison.ts` 计算并标出相邻变化或两列的严格大小关系，`reading-stats.ts` 从视图生成短标注。`reading-order.ts` 分配呈现方式，`reading-results.ts` 校验完整记录并重新判分。用 `pnpm eval:reading` 核对 6 组、9 题与 27 种呈现，另跑 `agent-reading-*.test.ts` 和 `agent-reading-*.pixel.test.ts`。改题目、分组、呈现或判分时核对 `READING_VERSION` 和题库指纹，影响可比性的改动须升版本。原始记录只放在 `.local/`。自动作答仅验证流程，不计入读者结果。

[标注布局实验](./docs/agent/eval.md#标注布局实验)独立于正式读图实验。`local-window.ts` 从原表截取局部窗口，保留全图计算的重点。`annotation-render.ts` 从主图标度读取点、线段和柱身，`annotation-layout.ts` 联合安排最多三个标签。改动后用 `pnpm eval:annotations` 核对遮挡、越界和外置高度，用 `pixel/agent-annotations.pixel.test.ts` 检查缩放、键盘操作与外置标签。不要把几何统计当作读者成绩。

[按需标注](./docs/agent/runtime.md#按需标注)由 `brief-page.ts` 在 `mode=density` 时加载。`density.ts` 按宿主解读结果和图宽选择标签、逐期方向与局部图，`density-page.ts` 负责交互。屏幕和 SVG 使用同一份决定。修改后运行 `pnpm eval:density`、`pnpm eval:presentation` 和 `pixel/agent-brief.pixel.test.ts`。真实调用先加 `--live --plan`。保留普通按需回答和第 2 版读图实验的默认行为。

[小时箱线图](./docs/agent/runtime.md#按小时追问箱线图)使用独立的冷库模拟表。`hourly-calendar.ts` 给服务端提供版本和日期，`hourly-data.ts` 生成观测并调用 `boxStats`。修改日期或生成规则时更新版本。`hourly-answer.ts` 保留实际焦点，`hourly-figure.ts` 复用图表标度。运行 `pnpm eval:hourly` 检查追问、离群时间和标注，页面交互见 `pixel/agent-hourly.pixel.test.ts`。

[时段标注](./docs/agent/runtime.md#在不同图形中标注同一段读数)由 `patterns.ts` 识别连续区间，`hourly-pattern.ts` 关联小时和原始测量，`pattern-figure.ts` 绘制三种明细，`hourly-review.ts` 同步日期和标注。改动 `read_hourly` 时同时运行 `pnpm eval:patterns` 和 `pnpm eval:hourly`，检查限定方向、换图、日期切换与追问选区。

[散点图解读](./docs/agent/runtime.md#比较两个数值字段)从 `insight.html?view=relation` 按需加载。`relation-table.ts` 保留列号和缺测，`relation-stats.ts` 只计算已配对的点。`relation-transport.ts` 与 `server/relation.ts` 只接受字段说明、当前计划和问题，禁止随请求附带原始行或组值。运行 `pnpm eval:relation` 核对方向、拟合和偏差落点，用 `pixel/agent-relation.pixel.test.ts` 检查粘贴与换轴。

[构成解读](./docs/agent/runtime.md#比较分项构成)从 `insight.html?view=composition` 按需加载。`table-text.ts` 与散点图共用单行 CSV 和制表符解析。`composition-stats.ts` 核对分母、并列和完整自然周，`composition.ts` 计算当前焦点。`/composition` 只接收分项名、期数、当前选择和问题。改动后运行 `pnpm eval:composition` 和 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-composition.pixel.test.ts`。共享导入逻辑变更还要验证 `agent-relation` 测试。

[读表分析](./docs/agent/analysis.md)在 `/agent/?mode=analysis` 下按需加载。`analysis.ts` 统一按原表下标截取连续区间，再调用各图的计算函数。`analysis-session.ts` 用 Runtime 保存计划和区间，`analysis-transport.ts` 校验模型边界。跨图评测先跑 `pnpm eval:analysis`，真实请求先加 `--live --plan`。同时运行 `RENDX_BROWSER=all pnpm test:pixel pixel/agent-analysis.pixel.test.ts pixel/agent-page.pixel.test.ts`。修改 `table-text.ts` 或 `insight.ts` 时同时检查原有的专项入口。

[多图回答](./docs/playground.md#多图回答)由 `playground/agent/src/brief.ts` 从一份绑定计划生成。保留主图行序，按主图实际横坐标绘制副图。改动时用 `pnpm eval:brief` 核对原值、差值方向、首期留空、重点和关键数字，用 `pnpm test:pixel pixel/agent-brief*.pixel.test.ts` 检查联动与导出。实测前查看[多图回答实测](./docs/agent/eval.md#多图回答实测)。

Agent 对话改动用 `pnpm eval:agent` 和 `pnpm eval:agent --suite complex` 离线核对。基础题追加 `--inject-errors --repair` 可覆盖单次纠错。选图策略用 `pnpm eval:agent --suite decision --compare skill --skills compact,routed,examples`，固定多轮上文用 `--context fixed`。离线模式只验证宿主和判分。本机开发站启动后用 `pnpm eval:browser` 复核绘制与交互。`--live` 使用模型额度，先用 `--plan` 核对上限。`holdout` 和 `transfer` 单独验收，修改题目或判分前阅读[评测与失败归因](./docs/agent/eval.md)。原始回放只保存在 `.local/`。

## 同步文档

- 根 README 提供安装、最小示例与阅读入口。包 README 和 LICENSE 由 `scripts/package-readmes.mjs` 生成。编辑模板后运行 `pnpm build && pnpm readmes`，再用 `pnpm docs:check` 核对。
- `docs/guide/` 按学习顺序组织，`docs/chart/` 说明图表配置与宿主接入，`docs/api/` 和 `docs/packages/` 用于查阅。包级 `AGENTS.md` 记录实现入口、维护约束和验证点。公开示例使用完整包名。
- 更新行为时同时修正源码注释、对应指南和测试。公开接口、运行行为或发布产物变化写入 changeset，版本 PR 生成 CHANGELOG。待验证的问题放进路线图。

## 子 agent 的模型与推理强度

每次使用子 agent，按任务的复杂度、不确定性、影响范围和验证难度分别选择 6.2 或更高的模型与推理强度。根据环境实际提供的模型能力和可用参数配置，留出适度余量，并在任务超出预期或结果不可靠时重新评估。

通过工具支持的参数落实配置。若环境无法单独配置，按实际限制执行。主 agent 负责提供上下文、整合结果并完成必要验证。
