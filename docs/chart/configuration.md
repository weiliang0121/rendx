# 图表配置

本页从[柱状图示例](./getting-started)继续，介绍通道、图形组合、绘图区、数据窗口和交互。公开选项类型为 `ChartPluginOptions<T>`。

## 通道与标度

用 `channels` 声明字段、类型、基线和标度。字段可写成名称或 `(datum, index) => value`；也支持通过 `encoding` 和 `scales` 分别设置字段与标度。当数据的类型有歧义时，显式声明 `type`，例如把数字年份用作类别。

| 需求           | 标度                                                            |
| -------------- | --------------------------------------------------------------- |
| 类别柱状图     | `bandScale`，使用 `bandwidth()` 计算柱宽                        |
| 类别折线或点图 | `pointScale`，给类别中心分配位置                                |
| 连续值         | `linearScale`、`logScale`、`powScale` 或 `sqrtScale`            |
| 日期           | `timeScale`，刻度和反解结果为 `Date`                            |
| 已有布局坐标   | `identityScale`                                                 |
| 颜色等非位置值 | `ordinalScale` 或 `sequentialScale`，由调用方或自定义 mark 消费 |

连续域可以通过 `domainRange()` 读取，类别域可以通过 `domainKeys()` 读取。气泡大小映射到半径像素；使用 `sqrtScale` 可让圆面积与非负数值成比例。用 `chart.resolution()` 检查像素分辨率，报告区分相邻位置能否独占设备像素，以及柱宽是否达到一个设备像素。报告仅供判断，窗口、聚合与样式由调用方决定。

## 选择与组合 mark

| mark                        | 适用数据                                                                  |
| --------------------------- | ------------------------------------------------------------------------- |
| `bar`、`point`              | 逐行绘制柱或点。柱可通过 `valueAxis` 选择方向，点可按 `size` 通道设置半径 |
| `line`、`area`              | 按系列绘制，系列身份来自 `series` 指定的通道                              |
| `arc`                       | 极坐标扇区                                                                |
| `box`、`violin`、`errorbar` | 使用统计结果绘制分布、区间和误差                                          |

通过 `markType` 选择单个 mark，默认是 `bar`。通过 `children` 叠加多个 mark，后声明的绘制在上面。子层可按通道覆盖图级字段或标度。双轴图给第二个子层指定独立的 y 标度，再用 `{type: 'axis', axis: 'y', side: 'right', child: 'rate'}` 绘制读取 `rate` 子层标度的右轴。

堆叠柱或堆叠面积可提供 `y` 与 `y0` 作为每段上界和下界。箱线图、小提琴图和误差棒可先用统计工具计算数据，再交给 mark。自定义 mark 与 guide 的入口见[扩展图表](./custom)。

## 绘图区、轴与分面

- `cartesian(plot)` 将标度空间平移到绘图区。轴带和图例留白由调用方留出。
- `polar({plot, ...})` 将 x 作为弧度，y 作为半径像素。饼图的角度区间可来自 `x0` 和 `x`，雷达图可用闭合折线。极轴和极坐标网格由宿主绘制。
- 圆环可用 `createArcMark({gap: 4, cornerRadius: 6})` 设置 4 像素平行缝。窄扇区会自动收小缝宽。内半径大于 0 时正值 `gap` 优先采用，`padAngle` 仍以弧度设置间隙。
- `guides` 声明 `axis`、`grid`、`legend` 或 `custom`。可用显式刻度值、最大标签数和格式化函数控制轴。自定义 guide 的输出可落在 grid、labels 或 guides 层。
- 启用 `transition.enter` 时，轴、网格和图例会随标记淡入。自定义 guide 可在 `attrs.opacity` 指定淡入终点，省略时淡入至完全不透明。
- `facet` 按字段分组并按 `columns` 排成网格。配置 `gap`、`titleHeight` 和 `title` 控制面板布局。`scales: 'shared'` 共用域，`'free'` 按面板计算域。标度工厂应使用传入的面板尺寸作为 range。`guides: 'edge'` 让轴沿外围排列，网格仍逐面板绘制。

## 窗口、过渡与交互

类别窗口按图级 x 通道取值筛选。假设每行代表一家店在某月的销售额，行键为 `门店/月`，横轴取月份。窗口保留一月时，所有门店的一月记录都会保留，`windowRange.end` 统计实际行数。折线与面积图按各自横轴的类别顺序连线。

切换分面字段、通道类型或基线后，调用 `chart.render()` 重新计算相应的数据域。空字符串可以独立成组，`null` 和 `undefined` 分面值会被跳过。

| 需求               | 配置或入口                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| 只绘制横轴窗口     | 启用 `window`，传入限定 x 域的标度。类别轴使用保留的类别，连续轴使用区间                         |
| 保持折线跨窗口边界 | 用 `window.pad` 带入相邻点；`window.overscan` 可扩大候选区间。默认均为 0                         |
| 启用数据或布局过渡 | 配置 `transition.enter`、`exit`、`update` 和可选的 `stagger`，时长使用毫秒                       |
| 悬停提示           | 配置 `tooltip`，可用 `format(hit)` 返回逐行文本；`hoverAt(x, y)` 可主动更新                      |
| 区间刷选           | 配置 `brush`，用 `axes` 选择 x、y 或双轴，通过 `brushSelection` 读取选择，用 `clearBrush()` 清空 |

## 运行时更新与查询

| 接口                                                            | 行为                                                           |
| --------------------------------------------------------------- | -------------------------------------------------------------- |
| `setData(data)`、`setKey(key)`                                  | 替换数据或行身份函数。更新数据时提供新的数组，保留对应行的 key |
| `setChannels(channels)`、`setScales(scales)`、`setCoord(coord)` | 替换通道、标度配置与坐标系                                     |
| `setFacet(facet)`、`setWindow(window)`                          | 更新分面与窗口，传 `null` 关闭对应功能                         |
| `register(def)`、`addMark(spec)`、`removeMark(id)`              | 注册 mark 定义并管理子层，`addMark()` 返回 id                  |
| `setGuides(guides)`、`setClip(enabled)`                         | 替换 guide 列表和图级裁剪设置                                  |
| `rowOf(key)`、`keysOf(id?, panel?)`、`nodesOf(id?, panel?)`     | 查询数据行、可见 key 和逐行节点                                |
| `scalesOf(id?, panel?)`、`domainsOf(id?, panel?)`               | 查询子层或面板生效的标度与域                                   |

`chart.render()` 根据最新配置重算节点。图表留白时先核对是否已安装、`coord` 是否存在、各子层的 x/y 通道是否有标度。配置警告默认启用，可用 `warnings: false` 关闭。

[图表架构](./architecture)说明这些配置如何影响节点生命周期和绘制顺序。
