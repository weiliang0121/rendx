# rendx-chart-plugin 维护指南

将行数据映射为引擎节点，并管理标度、标记、guide、布局、过渡与数据交互。

## 源码地图

| 入口                                                                                                                         | 职责                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [`plugin.ts`](./src/plugin.ts)、[`options.ts`](./src/options.ts)、[`types.ts`](./src/types.ts)                               | 公开配置、插件生命周期、帧编排和查询。                                   |
| [`spec/`](./src/spec/)                                                                                                       | 将 `ChartSpec` 编译为 `ChartPluginOptions`，解析图形、坐标与标度默认值。 |
| [`spec/input.ts`](./src/spec/input.ts)、[`spec/schema.ts`](./src/spec/schema.ts)、[`spec/theme.ts`](./src/spec/theme.ts)     | 校验 JSON 数据与字段引用，解析主题和系列色。                             |
| [`spec/request.ts`](./src/spec/request.ts)、[`spec/fit.ts`](./src/spec/fit.ts)、[`spec/fit-axis.ts`](./src/spec/fit-axis.ts) | 解析宿主数据集，按轴标签和图例计算绘图区。                               |
| [`transform/`](./src/transform/)                                                                                             | 数据变换声明、输入约束与按行、分组和窗口运算。                           |
| [`static/`](./src/static/)                                                                                                   | 无 DOM 的 SVG 字符串导出和浏览器位图合成。                               |
| [`internal/rows.ts`](./src/internal/rows.ts)、[`internal/facets.ts`](./src/internal/facets.ts)                               | 行键索引、窗口、系列排序、分组与面板布局。                               |
| [`internal/channels.ts`](./src/internal/channels.ts)、[`internal/marks.ts`](./src/internal/marks.ts)                         | 通道继承与域缓存、节点复用、裁剪和绘制顺序。                             |
| [`channel/`](./src/channel/)、[`scale/`](./src/scale/)、[`coord/`](./src/coord/)                                             | 取值、域聚合、位置映射、窗口与 join。                                    |
| [`mark/`](./src/mark/)、[`guide/`](./src/guide/)、[`stat/`](./src/stat/)                                                     | 数据几何、参考元素和统计计算。                                           |
| [`transition/`](./src/transition/)、[`interaction/`](./src/interaction/)                                                     | 过渡、逻辑命中、tooltip 和刷选。                                         |

## 修改约束

- `chartFromSpec()` 与 `chartPlugin()` 共用同一个插件。内置 mark 的局部选项通过子层 `definition` 传递，保持全局注册表不变。
- 显式域可用于空数据。自动域在 `shared` 下按全量数据、在 `free` 下按面板数据聚合，图级和子层遵循同一规则。标度工厂使用实际面板尺寸。
- 先聚合域，再按 x 域计算窗口。子层覆盖自己声明的通道，其余共享图级标度。
- 类别窗口按横轴类别筛选行，系列按域顺序绘制并保留缺值断段。分面聚合与绘制使用原始行下标，空字符串是有效类别。
- 连续窗口按系列和面板分别补齐邻点，逐行标记和窗口统计仍使用图级范围。改动时核对 `series-window.test.ts` 和 `pixel/chart-series.pixel.test.ts` 中的命中、缺值与跨面板裁剪。
- `ChartRows.sync()` 用原下标保存行引用，默认行键直接按下标查询，显式键只建一张反查表。更新时核对重复键、窗口、命中和字段回调下标。用 `pnpm bench:real large-series chart-layers` 复测更新与堆增量。
- 节点身份以行 key 或系列 key 为准。运行态按 mark 子层与面板隔离；进出窗口、退场中返回与销毁都须维持节点身份及层内顺序。
- mark 通过 `shape.from()` / `shape.options()` 和 `attrs` 更新，线宽使用 `strokeWidth`。guide 先按整图声明分配标识，再按面板筛选。保持 `buildGuides()`、插件和静态导出对同名轴与网格的编号一致。
- `sampling: 'minmax'` 只压缩投影后的连续线段。域、逻辑命中和过渡使用原始行，面积图上下边界同步保留极值。修改后运行 `pnpm bench:real large-series`。
- 声明式选项变动时同步 JSON Schema、解析器和文档示例。JSON 入口只接受纯数据。可执行的扩展逻辑由宿主通过 `compileChartSpec()` 之后的选项接入。
- `ChartRequest` 由宿主提供数据集和画布尺寸。通过数据集名称引用 `prepareChartDataset()` 生成的深冻结快照时可跨请求复用，仍逐图校验字段和行键。两种 JSON 入口共用 `validateReferences()`，按完整数据集校验 `tooltip.hit.panel`，空分面允许后续加载。
- `transform` 只属于 `ChartRequest`。先解析数据集，顺序变换，再按结果行校验字段、行键和面板。`prepareChartRequest()` 冻结变换结果，`layout(size)` 每次从原始布局声明计算，避免沿用上一次的角度和密度。
- `createChartSession()` 在 `spec/session.ts` 中维护冻结的原始请求和排版结果。`spec/patch.ts` 按变换前的行键合并，校验和编译成功后才更新插件。修改会话时对照完整重建，核对同键节点、系列、配色、键盘焦点和刷选结果。
- 判断刷选是否失效、子层能否复用时，绘图配置按字段值比较。对象的键顺序无关，分类域和调色板等数组保留顺序。原始请求只做浅比较，避免逐次遍历数据行。
- `spec/stream.ts` 以换行分隔事件，复用 `ChartSession`。一个接收器绑定一张图。修改协议时同步 `ChartStreamEvent`、`chartStreamEventSchema` 和运行时校验。核对跨块 UTF-8、末行、跳过错行和取消后续写。
- `channels.color` 对柱和点按类别填色，数字类别也不参与插值。折线和面积优先使用显式系列。核对 `theme.colorDomain`、同名图例和标记显式颜色的优先级。
- 分组柱图在分类带宽内按 `color` 的单位带状标度分配槽位，缺报保留空位。热力图按两个类别轴定位格子，`value` 映射到 `[0, 1]`，缺测格不参与命中。末步 `waterfall` 复用柱图基线，合计行不改变余额。
- [构建配置](./tsup.config.ts)按渲染、请求、图形和变换拆分 ESM，CJS 保持单文件。保留 ESM 的纯调用注解，只标注无外部副作用的初始化。修改入口或顶层初始化后用 `pnpm quality:check` 核对整包和[按需导入预算](../../scripts/quality/chart-import-budgets.json)。
- `diagnostics` 只报告最终排版变化和仍存在的冲突，保留输入路径。`compact` 在整轴上共用单位，提示按单值选择单位。
- 自动布局按字符与字号估算轴和图例尺寸。固定绘图区的缺省坐标由 `spec/frame.ts` 计算。修改布局时核对交互和静态导出的标度、刻度及格式，注意第一个子层的通道覆盖和空分面回退。
- `accessibility.keyboard` 开启后，按可浏览数据行维护一个列表焦点和一个当前选项，更新时以行键保持位置，卸载时移除 DOM 和挂载订阅。静态图只读取名称与摘要。
- 静态导出启用 `lazyLayers` 并复用引擎绘制指令。合成时用 `hasRenderer` 跳过空层，避免为读取结果创建新后端。新增图形属性时检查 SVG 写出与 Canvas 的一致性，保持 Node.js 路径不依赖 DOM、Path2D 和 rAF。
- 具名实例用 `chart.layerNames` 查找五个独立变换层，交互锁归属实例名。卸载通过 `app.unuse(chart)`。逻辑命中读取 offsetX/Y。启用刷选时注册指针锁，优先级为 25。

## 验证

从仓库根目录运行 `pnpm test packages/chart-plugin/tests`。变更请求解析或数据变换时，用 `pnpm bench chart-request` 对照数据集快照与请求复用的成本。运行 `pnpm test:pixel pixel/chart` 验证 Chromium 下的图表。需要对照三个浏览器时运行 `RENDX_BROWSER=all pnpm test:pixel pixel/chart`。

| 测试                                                                                                                                                                                                                                                       | 覆盖内容                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| [`chart-stream.test.ts`](./tests/chart-stream.test.ts)、[`pixel/chart-stream.pixel.test.ts`](../../pixel/chart-stream.pixel.test.ts)                                                                                                                       | 分块输入、错误恢复、首批数据绘制与会话续写。 |
| [`chart-patch.test.ts`](./tests/chart-patch.test.ts)、[`chart-session.test.ts`](./tests/chart-session.test.ts)、[`pixel/chart-session.pixel.test.ts`](../../pixel/chart-session.pixel.test.ts)                                                             | 局部更新、输入错误、交互状态与多图隔离。     |
| [`accessibility.test.ts`](./tests/accessibility.test.ts)、[`pixel/chart-accessibility.pixel.test.ts`](../../pixel/chart-accessibility.pixel.test.ts)                                                                                                       | 焦点、键盘浏览、可访问性树与触控取消。       |
| [`report-charts.test.ts`](./tests/report-charts.test.ts)、[`grouped-bar.test.ts`](./tests/grouped-bar.test.ts)、[`heatmap.test.ts`](./tests/heatmap.test.ts)、[`transform-waterfall.test.ts`](./tests/transform-waterfall.test.ts)                         | 分组槽位、色阶、合计行和声明式校验。         |
| [`prepared-request.test.ts`](./tests/prepared-request.test.ts)、[`transform.test.ts`](./tests/transform.test.ts)、[`transform-reshape.test.ts`](./tests/transform-reshape.test.ts)、[`transform-window.test.ts`](./tests/transform-window.test.ts)         | 变换顺序、结果规模、窗口计算与重新排版。     |
| [`fit-layout.test.ts`](./tests/fit-layout.test.ts)、[`color-channel.test.ts`](./tests/color-channel.test.ts)、[`tick-compact.test.ts`](./tests/tick-compact.test.ts)、[`pixel/chart-fit.pixel.test.ts`](../../pixel/chart-fit.pixel.test.ts)               | 自动布局、分类颜色和数值单位。               |
| [`request.test.ts`](./tests/request.test.ts)、[`fit.test.ts`](./tests/fit.test.ts)、[`tick-format.test.ts`](./tests/tick-format.test.ts)、[`pixel/chart-request.pixel.test.ts`](../../pixel/chart-request.pixel.test.ts)                                   | 数据集引用、布局与交互和导出的标签一致性。   |
| [`spec-input.test.ts`](./tests/spec-input.test.ts)、[`theme.test.ts`](./tests/theme.test.ts)                                                                                                                                                               | 结构化输入、错误路径与主题。                 |
| [`static.test.ts`](./tests/static.test.ts)、[`multi-chart.test.ts`](./tests/multi-chart.test.ts)、[`pixel/chart-static.pixel.test.ts`](../../pixel/chart-static.pixel.test.ts)、[`pixel/chart-multi.pixel.test.ts`](../../pixel/chart-multi.pixel.test.ts) | Node.js SVG、浏览器位图与多图生命周期。      |
| [`spec.test.ts`](./tests/spec.test.ts)、[`spec-scale.test.ts`](./tests/spec-scale.test.ts)、[`chart-cache.test.ts`](./tests/chart-cache.test.ts)                                                                                                           | 声明编译、标度选项与缓存失效。               |
| [`chart-join.test.ts`](./tests/chart-join.test.ts)、[`compose.test.ts`](./tests/compose.test.ts)、[`facet.test.ts`](./tests/facet.test.ts)                                                                                                                 | 标记复用、层叠和面板。                       |
| [`window.test.ts`](./tests/window.test.ts)、[`channel.test.ts`](./tests/channel.test.ts)、[`scale.test.ts`](./tests/scale.test.ts)                                                                                                                         | 域、候选行与标度。                           |
| [`transition.test.ts`](./tests/transition.test.ts)、[`reflow-guides.test.ts`](./tests/reflow-guides.test.ts)、[`interaction.test.ts`](./tests/interaction.test.ts)                                                                                         | 过渡、同步布局与指针。                       |
| [`pixel/chart.pixel.test.ts`](../../pixel/chart.pixel.test.ts)、[`pixel/chart-spec.pixel.test.ts`](../../pixel/chart-spec.pixel.test.ts)                                                                                                                   | 真实 Canvas 2D 和 SVG 输出。                 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/chart/architecture.md) · [版本记录](./CHANGELOG.md)
