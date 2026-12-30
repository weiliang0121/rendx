# 插件协作与持久化

图表层将数据映射到画布局部像素，编辑器插件围绕场景矩阵与可编辑图元素工作。把两类功能放进同一个 App 时，明确共享的交互和各自的状态来源。

## 同一 App 中的行为

多个图表通过唯一的 `id` 区分图层、提示和交互锁。使用 `app.unuse(chart)` 卸载单个实例。示例见[安装多张图](./agent-harness#在同一-app-中安装多张图)。

| 插件           | 与图表共存时的行为                                                                         |
| -------------- | ------------------------------------------------------------------------------------------ |
| Zoom           | 更新场景矩阵；图表层使用独立变换。图表缩放通过更新标度域和窗口实现                         |
| Selection      | 根据引擎的几何命中处理选择；图表 tooltip 与刷选根据数据反查                                |
| Drag / Connect | 面向可编辑元素；图表 mark 的几何由数据产生。配置刷选后，chart 以优先级 25 注册指针独占通道 |
| Graph          | 管理可编辑的图元素、端口和边依赖                                                           |
| Grid / Minimap | 面向编辑视图；图表参考线用图表 guide，图表的数据视窗由标度控制                             |
| History        | 保存 App 的场景快照，图表状态由宿主管理                                                    |

图表命中接收事件层的 `offsetX/Y`。场景变换后的 `worldX/Y` 用于场景节点的交互。

## 保存与恢复

使用[绘图请求](./agent-harness)时，保存原始 `ChartRequest` 和数据集版本，恢复时由宿主重新提供数据和尺寸。需要保留当时的画面时，可以保存解析出的 `spec` 和 `size`。其中 `spec.data` 包含实际数据行，存储前应检查数据范围。

使用[声明式配置](./configuration)时，可以保存 `ChartSpec` 中可序列化的数据和选项。恢复时先还原日期等特殊类型，再调用 `chartFromSpec()`。如果使用格式化函数或自定义 mark，先用 `compileChartSpec()` 还原选项，再由宿主补上函数和定义。

图表插件没有 `serialize()`，`App.toJSON()` 跳过通过 `Plugin.layers` 声明的五个图表层。`restoreFromJSON()` 保留这些层。

编辑器的 `HistoryPlugin.push()` 仍可用于其他场景内容。图表的撤销可以由宿主保存输入状态，恢复时用图表的 setter 和 `render()` 重算。场景快照格式见[序列化 API](/api/serialization)。

## 绘制预算

窗口控制参与当前更新的行数；`performance.maxParked` 控制离开窗口后缓存的节点数。`fitChartSpec()` 可从画布尺寸推导轴带和标签密度。固定布局的密集标签可通过 `tick.interval`、`tick.maxLabels` 和 `label.rotate` 调整。

图表的图层开销与基准入口分别见[图表架构](./architecture#成本与限制)和[性能基准](/benchmarks)。
