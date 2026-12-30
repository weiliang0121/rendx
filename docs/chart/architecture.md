# 图表架构

`ChartPlugin` 将结构化数据转换为 Rendx 节点。它管理数据、标度、坐标系与节点生命周期，绘制由引擎的 Canvas 2D 或 SVG 后端完成。首次配置见[图表快速开始](./getting-started)。

## 从配置到图表实例

[绘图请求](./agent-harness)经过 `parseChartRequest()` 解析后得到 `spec` 和 `size`。解析器读取内联行或宿主提供的数据集，按顺序执行[数据变换](./transforms)，再按结果表校验字段和行键。`prepareChartRequest()` 把数据准备与 `layout(size)` 分开，让多次排版共用变换结果。自动布局时，它复用编译后的标度和分面配置，按格式化后的刻度计算绘图区。交互插件和静态导出都使用这份显式布局。

`chartFromSpec(spec)` 依次调用 `compileChartSpec(spec)` 和 `chartPlugin(options)`。编译阶段选择图形、创建标度工厂，并把字段名转换为取值规则。此时无需挂载画布。传给 `app.use()` 后，实例负责数据更新、交互和帧调度。

[更新已有图表](./agent-harness#更新已有图表)时，`createChartSession()` 同时保留原始请求和上次排版结果。补丁先合并到原始请求，通过变换、引用校验和布局后再更新插件。图形配置和层顺序不变时，可以沿用同一行键或系列的节点。即使节点被复用，取值和分类色映射也以本次编译结果为准。

[流式绘图](./streaming)把分块传输的 NDJSON 拆成完整事件。`create` 建立具名会话，`patch` 复用会话的校验和更新流程，`done` 结束本次输入。传输状态与图表生命周期分开，宿主可以在下一轮继续更新这张图。

## 数据管线

```mermaid
flowchart TB
accTitle: 图表的数据管线
accDescr: 通道基于全量数据聚合出域，标度决定坐标映射。可选的 x 窗口筛选行，mark 将可见行转换为场景节点，guide 根据标度和绘图区生成。
  Data[全量数据] --> Panels[按需分面]
  Panels --> Scale[按通道聚合域并建立标度]
  Plot[绘图区] --> Scale
  Scale -->|可选的 x 窗口| Rows[选择可见行及行 key]
  Rows --> Mark[mark 生成场景节点]
  Scale --> Guide[guide 生成坐标轴和图例]
  Plot --> Guide
```

标度工厂接收 `ChannelDomain` 和当前绘图区 `PlotRect`。通道显式指定 `domain` 时使用该域，否则从数据聚合。分面默认共用全量数据域，每个面板按自身尺寸计算映射范围。`facet.scales: 'free'` 时，图级通道和子层自己的通道都会按当前面板的行聚合。

标度实例保留调用方给定的域。窗口在域聚合之后筛选可见行，因此改变 x 窗口时不必重新按屏内数据缩小其他轴的域。

| 契约             | 输入与输出                            | 关键语义                                                           |
| ---------------- | ------------------------------------- | ------------------------------------------------------------------ |
| `ChannelSpec<T>` | 字段名或取值函数 → 原始通道值         | 可声明连续或类别类型、显式域、基线和标度                           |
| `Scale`          | 域中的值 ↔ 标度空间中的位置           | `map()` / `invert()`；类别标度可提供带宽，连续与时间标度可提供刻度 |
| `Coord`          | 一对标度位置 ↔ 画布局部坐标           | 直角坐标接收绘图区内的像素，极坐标接收弧度和像素半径               |
| `MarkDefinition` | 一行或一组行、标度与坐标系 → 视觉节点 | `create()` 分配节点，`update()` 更新几何、属性与可见性             |
| `GuideSpec`      | 标度与绘图区 → 参考图形和文字         | 内置轴、网格和图例，也可提供自定义求值函数                         |

`MarkRow.values` 保存映射前的通道值。`baselineOf()` 查找逐行基线通道（如 `y0`）、通道声明基线，最后使用 0。对于自动聚合的连续域，显式声明的基线参与域计算。非位置通道还可以使用 `ordinalScale` 或 `sequentialScale` 将值映射为颜色等输出。

[分组柱图](./configuration#分组柱图)和[热力图](./configuration#热力图)都使用直角坐标。声明式编译器为辅助通道设置 `[0, 1]` 的输出范围。直接使用 `createBarMark({ grouped: true })` 时，为 `color` 提供这个范围的带状标度，柱子按组内位置和带宽缩放。使用 `createHeatmapMark()` 时，为 `x`、`y` 提供带状标度，为 `value` 提供映射到同一单位区间的数值标度。

[瀑布图](./transforms#用瀑布图拆解门店利润)在请求解析时计算各行的起点和终点，绘制时复用 `bar`。因此缩小窗口只改变可见行，第一根可见柱仍保留此前的累计余额。需要从零重新累计时，在 `waterfall` 前先筛选数据。

## 行身份与节点生命周期

`key` 默认为行索引，按原始下标读取同步时的行引用。数据会排序、插入或删除时，提供稳定的业务键。插件维护一张从业务键到原下标的映射，重复键只保留第一次出现的行。JSON 声明要求显式行键唯一。逐行 mark（如 `bar`、`point`）每行维护一个节点；系列 mark（如 `line`、`area`）按指定的系列通道分组，组内按 x 排序，每组维护一个节点。

| 状态      | 含义                             | 处理                 |
| --------- | -------------------------------- | -------------------- |
| `enter`   | 当前可见且没有节点               | 创建并更新           |
| `update`  | 仍在绘图区对应的候选集内         | 更新已有节点         |
| `park`    | 离开窗口，数据仍存在             | 摘下并保留，可供复用 |
| `reenter` | 已停放的节点回到窗口             | 重新挂载并更新       |
| `remove`  | 数据被移除，或池容量不足时被淘汰 | 销毁节点             |

多个 mark 共享图级数据、key、窗口和坐标配置。运行状态按「mark 子层 × 分面」保存。组合图在各自的范围内维护节点表和 join，后声明的 mark 绘制在上方；数据变化时新增节点也按该顺序插入。用 `nodesOf(id, panel)`、`seriesNodesOf(id, panel)`、`scalesOf(id, panel)` 和 `lastJoinOf(id, panel)` 查找指定子层和面板。

## 图层与裁剪

| 图层            | 内容                   | 默认实际层级 |
| --------------- | ---------------------- | ------------ |
| `chart:grid`    | 绘图区背景和网格线     | 1            |
| `chart:marks`   | 数据 mark              | 2            |
| `chart:labels`  | 刻度、轴标题和图例文字 | 3            |
| `chart:guides`  | 轴线、刻度线和图例图形 | 4            |
| `chart:overlay` | 悬停提示、准线与刷选框 | 5            |

这组层级以只有引擎默认层和事件层为前提。其他插件或用户层占用索引时，`App.acquireLayer()` 按可用索引分配。具名实例通过 `chart.layerNames` 读取层名。图表层使用 `independentTransform`，坐标由标度和绘图区决定。只有 marks 层默认接受几何命中，图表 tooltip 与刷选使用逻辑命中。

默认 plot 裁剪应用到 mark 节点，参考线和标签仍可绘制在绘图区之外。用图级 `clip` 设置默认值，或用子层 `clip` 覆盖。分面使用系列标记、`window.pad` 补边或 `window.overscan` 预取时，每个面板单独裁剪，避免域外线段进入相邻面板。其余情况下，分面共享由多个矩形拼成的裁剪路径。引擎的逐层视口剔除是另一层机制，`chart:labels` 与 `chart:overlay` 关闭该剔除。

## 过渡与帧

`enter` 和 `exit` 过渡改变节点不透明度。`update` 对同一 key 上变化的有限数值通道插值，mark 用每帧的值重算几何。带状标度和点标度上的数字代表类别，直接切换到目标值，避免过渡时经过无关类别。系列 mark 按行 key 逐点插值，新点使用目标值，离开系列的点立即退出路径。淡出期间同一 key 返回时，可复用原节点并从当前不透明度继续。

`reflow: 'follow'`（默认）在 `update.duration` 内插值标度和分面布局，guide 与 mark 共享进度。`'freeze'` 立即切换布局，通道值仍可插值。`exitOnReflow` 控制布局变化时离场节点淡出或立即摘除。

引擎在场景 tick 之后和绘制之前执行 `App.onFrame()`。挂载后由 rAF 驱动；测试可以用 `app.advance(time)` 精确推进。形状几何按 `shape.from()` 或 `shape.options()` 更新，属性使用 `attrs`，使引擎同步更新标记和几何缓存。

## 逻辑命中

Tooltip、刷选和 `chart.hitTest(px, py)` 按数据反查。输入是事件层的 `offsetX/Y`，经过坐标系和标度反解后，在可见候选行中选取结果。类别轴取最近类别，连续轴可通过 `radius` 限制像素距离。组合图的 tooltip 可从一次命中取得多个子层的通道值。

分组柱图按主类别命中时，`hit.rows` 包含该类别下各组的记录。热力图同时反解两个类别轴，按行列交点查找记录，缺测格不参与命中。

[键盘浏览](./agent-harness#键盘浏览和图表摘要)从同一组面板、有效子层和窗口取行。按行键定位可区分同一类别的多条记录。挂载后，插件在画布容器中创建一个 DOM 焦点入口，只为当前行创建选项元素。焦点标记和读数独立于图表的五个逻辑层，卸载时移除元素、监听器和待执行的挂载回调。

## 成本与限制

- 每个 App 可安装一个默认图表和多个[具名图表](./agent-harness)。各实例独立维护图层和指针交互。卸载一个实例使用 `app.unuse(chart)`。
- 每个实例声明五个逻辑层。默认 Canvas 配置下，单图加上默认层和事件层共七张全尺寸画布。800 × 600 CSS 像素、DPR 2 时，按每像素 4 字节折算约 51.3 MiB。每增加一个实例再分配五张画布。
- 开启 [`lazyLayers`](/api/engine#按需创建渲染器) 后，实际画布数量取决于用到的图层。事件层始终保留，背景、坐标轴、标记、标签和交互等内容按各自所在的层分配。独立图表的实测开销见[多图基准](/benchmarks#多图的图层分配)。相同结构的小图可优先使用分面。
- `performance.maxParked` 分别限制每个子层、每个面板的停放节点数。全量域聚合仍处理全量数据，窗口过滤决定参与 mark 更新的行数。
- 折线和面积可启用[按像素列采样](./configuration#密集折线与面积图)。mark 只压缩投影后的点列，过渡仍按行插值，每帧重新选择极值。运行 `pnpm bench:real large-series` 对比两种后端在相同数据下的更新耗时和绘制点数。
- `fitChartSpec()` 将自动布局的结果写入绘图区和辅助元素配置，guide 按这些显式尺寸绘制。通过 `tick.maxLabels`、间隔、旋转或格式化控制轴标签密度。
- 图表数据、标度与运行状态由宿主持有。场景快照跳过图表声明层，持久化方式见[插件协作与持久化](./boundaries)。

## 实现与验证

| 契约                     | 源码                                                            | 测试入口                                                                                                                  |
| ------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 工具输入与主题           | `spec/input.ts`、`spec/schema.ts`、`spec/theme.ts`              | `spec-input.test.ts`、`theme.test.ts`                                                                                     |
| 数据变换与分类色         | `transform/`、`spec/request.ts`、`spec/theme.ts`                | `transform*.test.ts`、`prepared-request.test.ts`、`color-channel.test.ts`、`pixel/chart-static.pixel.test.ts`             |
| 分组柱图、热力图与瀑布图 | `mark/bar.ts`、`mark/heatmap.ts`、`transform/stack.ts`          | `grouped-bar.test.ts`、`heatmap.test.ts`、`transform-waterfall.test.ts`                                                   |
| 流式绘图                 | `spec/stream.ts`                                                | `chart-stream.test.ts`、`pixel/chart-stream.pixel.test.ts`、`pixel/chart-playground.pixel.test.ts`                        |
| 局部更新与交互状态       | `spec/patch.ts`、`spec/session.ts`、`interaction/controller.ts` | `chart-patch.test.ts`、`chart-session.test.ts`、`pixel/chart-session.pixel.test.ts`                                       |
| 数据集与自动布局         | `spec/request.ts`、`spec/fit.ts`、`guide/format.ts`             | `request.test.ts`、`fit*.test.ts`、`tick-*.test.ts`、`pixel/chart-request.pixel.test.ts`、`pixel/chart-fit.pixel.test.ts` |
| 静态导出与多图           | `static/`、`plugin.ts`                                          | `static.test.ts`、`multi-chart.test.ts`、`pixel/chart-static.pixel.test.ts`、`pixel/chart-multi.pixel.test.ts`            |
| 通道、域与窗口           | `internal/rows.ts`、`internal/channels.ts`、`scale/`            | `channel.test.ts`、`scale.test.ts`、`window.test.ts`                                                                      |
| 节点复用、组合与分面     | `internal/marks.ts`、`internal/facets.ts`、`mark/`              | `chart-join.test.ts`、`compose.test.ts`、`facet.test.ts`                                                                  |
| 系列采样                 | `mark/base.ts`、`mark/line.ts`、`mark/area.ts`                  | `large-series.test.ts`、`pixel/large-series.pixel.test.ts`                                                                |
| 布局与过渡               | `transition/`、`guide/`                                         | `transition.test.ts`、`reflow-guides.test.ts`                                                                             |
| 键盘与辅助技术           | `interaction/accessibility.ts`                                  | `accessibility.test.ts`、`pixel/chart-accessibility.pixel.test.ts`                                                        |
| 交互与后端               | `interaction/`、`guide/`                                        | `interaction.test.ts`、`backends.test.ts`、`pixel/chart.pixel.test.ts`                                                    |

包级路径分别以 `packages/chart-plugin/src/` 与 `packages/chart-plugin/tests/` 为根。
