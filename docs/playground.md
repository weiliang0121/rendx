---
pageClass: example-index
---

# 示例库

在线 Agent 示例使用预设问题，数据在浏览器里处理。选一个场景就能运行，无需配置模型。

- [读表分析](https://weiliang0121.github.io/rendx/playground/agent/?mode=analysis) 粘贴表格，圈选一段时间连续追问。
- [自由绘图](https://weiliang0121.github.io/rendx/playground/agent/) 按渠道拆分订单，或把支付时序图改成流程图。
- [图表源码](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=chart-follow-up) 逐步回放选区和更新请求，修改源码后重跑。
- [图编辑器](https://weiliang0121.github.io/rendx/playground/basic/editor.html) 拖动节点，连接端口，再撤销连线。

更多示例见[字段与解读](#选择字段和解读图表)、[订单联动与实时更新](#订单联动与实时更新)、[图表示例](#图表示例)和[基础示例](#基础示例)。要把绘图接入自己的 Agent，见[请求校验与导出](/chart/agent-harness)。

## Agent 对话

### 在一张表上连续追问

打开[读表分析](https://weiliang0121.github.io/rendx/playground/agent/?mode=analysis)，可直接选「冷库用电」或「每周订单」。也可以点「粘贴表格」，粘贴下面的订单，勾选允许相加计算占比，点「开始分析」。

```csv
日期,外送,到店,自提
03-01,990,110,100
03-02,80,90,30
03-03,85,82,32
03-04,78,84,29
03-05,165,53,26
03-06,88,70,23
03-07,82,52,26
03-08,75,35,15
03-09,499,1,5
```

**外送占比上升，订单量也增加了吗？**

1. 拖选 03-02 到 03-08，或用「从」「到」指定连续的至少 3 期。选「占比上升最多」，外送占比从 40% 升到 60%。
2. 点「它的原值也增长了吗？」查看原值。外送从 80 单降到 75 单，总量从 200 单降到 125 单。总量降得更快。
3. 切到「箱线与离群点」，点「核对原表」查看 03-05 的 165 单。选区外的 990 单和 499 单不参与计算。

点「分析记录」里的回答可恢复当时的区间和字段，继续追问。点 SVG 下载图和解读。**换表、刷新或离开会清空分析记录。**

### 自由绘图

打开[自由绘图](https://weiliang0121.github.io/rendx/playground/agent/)，在初始订单图上点选一天或拖选多天。用键盘时先聚焦图表，左右键浏览，Enter 选中，Shift 加方向键扩选，Esc 清除。卡片右上角可查看原表或导出带选框的 SVG。

| 想做什么         | 操作与结果                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 连续修改同一张图 | 清空选区，选「更新图 1」和「按渠道拆分」。框选周三到周五，点「改成折线图」再点「只看选中项」，图 1 留下三天共 342 单。                   |
| 保留原图对照     | 选「新增图表」和「整周趋势」。图 2 展示七天，图 1 仍显示三天。操作其他图的选区可能切换更新目标，提交前核对图号。                         |
| 双图联动与分流   | 在初始订单图选「双图联动」，框选周三到周五，App 有 210 单，Web 有 132 单。切到「分流模拟」，把一号仓调到 70%，两仓分别分到 239、103 单。 |
| 绘制配图         | 选「新增图表」和「支付时序图」。选择刚才的图号，点「改成流程图」再点「改为横向」。用表格核对六条消息的起点和终点。                       |

联动和分流只适用于内置订单。切换数值图与配图会新增图号。要画复杂分组或嵌套时序片段，见 [Mermaid 配图](/guide/mermaid)。

#### 恢复和回放会话

在「历史」中继续对话、逐步回放或导出 JSON。回放不会重发请求。对话只保存在当前浏览器，清除站点数据会删除记录。分享 JSON 前请检查其中的问题、回复、工具参数、图表数据和交互记录。

## 选择字段和解读图表

### 绑定结果表字段

打开[字段绑定](https://weiliang0121.github.io/rendx/playground/agent/binding.html)，把「每周订单」的横轴从周次换成周一日期，原表 12 行的顺序不变。勾选「实收金额」后，纵轴改用元，图中不再显示两个以单为单位的指标。展开「当前绑定」核对[字段 ID 与系列](/packages/runtime#绑定结果表字段)。

### 突出系列和标注数据点

在[视觉表达](https://weiliang0121.github.io/rendx/playground/agent/binding.html?mode=visual)里突出「线上订单」，把标注移到「最低点」，核对 W01 的 182 单。点「对照原图」比较标注前后，选区保留，导出的 SVG 与当前显示一致。

### 图表解读

| 想核对什么               | 运行示例                                                                                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 订单在哪周回落最多       | [每周订单](https://weiliang0121.github.io/rendx/playground/agent/insight.html)选线上订单和「相邻变化」。从 W04 的 269 单降到 W05 的 188 单，减少 81 单。                                                    |
| 何时首次达标             | [局部转折](https://weiliang0121.github.io/rendx/playground/agent/insight.html?reading=turn)切换全程、转折和连续走势。把目标线设为 300 单，12 周里有 5 周达标，首次在 W08。                                  |
| 总体和分组的趋势是否一致 | [冷库用电与气温](https://weiliang0121.github.io/rendx/playground/agent/insight.html?view=relation)先看「整体相关」，再选「对照各组」。整体拟合线向下，按站点拆开的三条线都向上。                            |
| 用电减少，占比为何上升   | [冷库用电构成](https://weiliang0121.github.io/rendx/playground/agent/insight.html?view=composition)对照 6 月 27 日和 28 日。制冷从 480 降到 450 kWh，其他用电从 320 降到 150 kWh，制冷占比从 60% 升到 75%。 |

「看变化」里的刷选只标记范围，解读仍基于全表。要在选区内重新计算，请用[读表分析](#在一张表上连续追问)。

### 粘贴自己的表格

复制带表头的 CSV 或制表符分隔文本，每条记录占一行。单位写在列名末尾的括号里。比较占比时，至少提供两个同单位、非负且互不重叠的分项，去掉合计和占比列。

| 入口                                                                                          | 数据要求                                                                                                                 |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [读表分析](https://weiliang0121.github.io/rendx/playground/agent/?mode=analysis)              | 3 至 60 期。首列按时间排序且标签唯一，后接 1 至 10 列完整数值。                                                          |
| [看关系](https://weiliang0121.github.io/rendx/playground/agent/insight.html?view=relation)    | 3 至 500 行，最多 12 列，至少两列数值。缺测留空，只比较成对的数值。可用有 2 至 6 个不同取值且有重复的文本列分组。        |
| [看构成](https://weiliang0121.github.io/rendx/playground/agent/insight.html?view=composition) | 首列填 2 至 60 个不同期间，后接 2 至 10 列可相加的分项，缺测留空。查每周峰值时按日期升序排列，用 `YYYY-MM-DD` 标记每天。 |

在「看关系」和「看构成」中，换表失败会保留原图，可修改后重试。刷新或切换到其他解读页面后需要重新粘贴。

### 按需回答

在[每周订单](https://weiliang0121.github.io/rendx/playground/agent/brief.html?mode=auto)里依次选「净变化」「整体走势」「逐周增减」，比较一个读数、一张折线图和上下两张图。换成[月度收支](https://weiliang0121.github.io/rendx/playground/agent/brief.html?mode=auto&dataset=cashflow)，对比「标出差距」和「逐月差额」。

### 多图回答

[每周订单](https://weiliang0121.github.io/rendx/playground/agent/brief.html)的上图显示原值，下图显示逐周增减。点下图 W05，两图同步选中，算式为 `188 − 269 = −81 单`。在[月度收支](https://weiliang0121.github.io/rendx/playground/agent/brief.html?dataset=cashflow)中交换收入与支出，差额正负随之反转。点「导出 SVG」一起保存两图、解读和选区。

### 按需标注

在[冷库温度](https://weiliang0121.github.io/rendx/playground/agent/brief.html?mode=density)里用 24 次测量对比「只标最高」和「局部转折」。局部图会调整纵轴，比较幅度时看读数。

### 小时箱线图

以下示例使用另一份模拟表，每 5 分钟测量一次，持续 14 天。

| 想核对什么             | 运行示例                                                                                                                                                                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 哪个小时温度最高       | [小时箱线图](https://weiliang0121.github.io/rendx/playground/agent/hourly.html)合并 14 天同一小时的测量。中位数最高在 14 时，单次最高在 18 时。换成单日会重算箱体。                                                                                  |
| 离群点前后是否都在界内 | [离群点最多](https://weiliang0121.github.io/rendx/playground/agent/hourly.html?view=outliers)显示 18 时有 3 次，[孤立离群](https://weiliang0121.github.io/rendx/playground/agent/hourly.html?view=isolated)只有 2 次。18:55 缺少同小时的下一次测量。 |
| 哪些时段重复出现高值   | [多日重复](https://weiliang0121.github.io/rendx/playground/agent/hourly.html?view=recurring)中有 5 天在 13:40、13:45 和 13:50 都超过这一小时的上四分位数。展开「原始读数」核对。                                                                     |

## 订单联动与实时更新

### 多视图联动

打开[订单分流模拟](https://weiliang0121.github.io/rendx/playground/agent/views.html)，点「周末」。App 的 125 单和 Web 的 107 单共 232 单。把一号仓调到 61%，切到「订单流程」核对两仓的 142 单和 90 单。各视图可分别导出 SVG，刷新会重置示例。

### 流式订单演示

打开[流式订单](https://weiliang0121.github.io/rendx/playground/agent/live.html)，在周三收到 50 单后点「暂时断开」，再点「继续接收」。整周先收到 718 单，周三补报 46 单后总计 764 单。浏览器允许会话存储时，刷新同一标签页可恢复进度。「取消本轮」会结束接收并保留画面。

## 图表示例

[图表示例目录](https://weiliang0121.github.io/rendx/playground/chart/)和[基础示例目录](https://weiliang0121.github.io/rendx/playground/basic/)里的源码都可编辑。窄屏上先点「编辑源码」。点 Run 或按 Ctrl + Enter（Mac 上用 ⌘ + Enter）重绘，点 Reset 恢复原始示例。图表跟随站点主题，基础示例使用浅色画布。

### 请求更新

| 运行示例                                                                                                | 操作与结果                                                                                                                                |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| [更新已有图表](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=chart-session)     | 点「周三 +40 单」，再补录周六。试一次「无效更新」，`safeUpdate()` 报告 `channels.y`，原图仍可导出。                                       |
| [Agent 流式绘图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=chart-stream)    | 点「暂停」再点「下一条」查看 [NDJSON](/chart/streaming)。第 4 行缺少星期，合计保持 350 单。下一行补齐周五后变为 480 单。                  |
| [选中日期后追问](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=chart-follow-up) | 点「按渠道拆分」，核对选中三天的 342 单。放大选区再恢复整周，选区不变。「合计不符」和「错误字段」都会保留原图。点「回放」可逐步查看请求。 |

### 数据变换

切换图表上方的参数，点「查看数据」核对[变换后的结果行](/chart/transforms)。悬停查看完整数值。拖动分栏或在宽屏上勾选 320 px 检查窄屏布局。「导出 SVG」会保留当前参数、主题和尺寸。

| 任务               | 运行示例                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 比较金额与占比     | [分渠道销售额](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=channel-sales)切换堆叠方式。                |
| 按不同指标取前五名 | [门店排行](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=store-ranking)切换销售额、订单量和客单价。      |
| 观察长期走势       | [移动平均](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=moving-average)切换 3、7、14 日窗口。           |
| 比较频数分布       | [频数直方图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=histogram)切换组距，核对总数始终为 342。      |
| 区分增量和增速     | [月度订单同比](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=period-comparison)比较 8 月和 11 月的基数。 |

### 报表图形

| [报表图形目录](https://weiliang0121.github.io/rendx/playground/chart/#报表图形)                 | 切换参数后核对                                                            |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [分组柱状图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=grouped-bar) | 切换横竖方向，南山店缺报的外卖始终留空。                                  |
| [热力图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=heatmap)         | 周三 00–04 时记录为零，周四 16–20 时缺测。                                |
| [瀑布图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=waterfall)       | 从销售额依次扣除成本、人工和店租，比较预算利润 14 万元和实际利润 9 万元。 |

### 按图形和交互查找

| 任务               | 运行示例                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 比较类别           | [柱状图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar) · [横向条形图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar-horizontal) · [堆叠柱](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar-stacked)                                                                                                                                                                   |
| 展示趋势           | [折线图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line) · [多系列折线](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line-multi) · [面积图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=area) · [堆叠面积](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=area-stacked)                                                                            |
| 比较关系或分布     | [点图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=point) · [气泡图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bubble) · [箱线图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=box) · [小提琴图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=violin) · [误差棒](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=errorbar) |
| 使用极坐标         | [饼图 / 环形](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=pie) · [玫瑰图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=rose) · [雷达图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=radar)                                                                                                                                                                                  |
| 并排或叠加多组数据 | [组合图](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=compose) · [矩形网格](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=facet)                                                                                                                                                                                                                                                                        |
| 调整坐标和可见范围 | [坐标轴与网格](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=guides) · [对数轴](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=log) · [越界裁剪](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=clip) · [窗口](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=window)                                                                                       |
| 更新数据时加入动画 | [过渡动画](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=transition) · [长度变化](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=reflow) · [折线数据过渡](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line-flow)                                                                                                                                                                |
| 查看读数或框选数据 | [悬停提示](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=tooltip) · [刷选](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=brush)                                                                                                                                                                                                                                                                          |
| 定制图形和配色     | [自定义 mark 与 guide](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=custom) · [色卡](https://weiliang0121.github.io/rendx/playground/palette/)                                                                                                                                                                                                                                                                                  |

使用自己的图形或主题，见[扩展标记与辅助元素](/chart/custom)和[图表配色](/chart/palette)。

## 基础示例

从[基础图形](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=basic-shapes)开始，用 `Node.create()` 设置样式，用 `shape.from()` 改几何参数。编辑源码后点 Run 重绘。

| 任务             | 运行示例                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 绘制图形         | [圆角矩形](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=round-rect) · [自由路径](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=path-shape) · [符号图元](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=symbol) · [图片节点](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=image)                                         |
| 设置样式与裁剪   | [虚线样式](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=dash-patterns) · [渐变](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=gradient) · [静态裁剪](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=static-clip)                                                                                                                                 |
| 用数据构造路径   | [扇形与弧](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=sector-arc) · [多边形与曲线](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=polygon-curve) · [面积图](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=area-chart)                                                                                                                          |
| 组织节点与图层   | [场景树](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=scene-tree) · [多图层](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=multi-layer) · [层叠顺序](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=z-index) · [变换分组](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=transform)                                       |
| 控制可见性和命中 | [显示开关](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=visibility-toggle) · [指针事件](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=pointer-events) · [事件冒泡](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=event-bubbling)                                                                                                                |
| 响应指针操作     | [交互悬停](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=interactive-hover) · [拖拽交互](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-drop) · [自定义数据](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=custom-data)                                                                                                                      |
| 控制动画         | [平移与缩放](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=translate-animation) · [旋转动画](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=rotate-animation) · [属性动画](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=attribute-animation) · [缓动对比](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=easing-showcase) |
| 动态显示图形     | [扇形生长](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=sector-animation) · [仪表盘](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=arc-gauge) · [裁剪揭示](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=clipbox-animation) · [太阳系](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=solar-system)                      |

### 引擎特性

打开[Canvas 局部重绘](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=dirty-regions)，分别开启和关闭局部重绘，点「改两端」比较清除的区域数与设备像素数。也可查看[批量绘制随机圆](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=random-circles)、[场景序列化](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=serialization)和[帧率插件](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=plugin)。

### 图编辑器与插件

[运行完整编辑器](https://weiliang0121.github.io/rendx/playground/basic/editor.html)或查看[编辑器操作与插件分工](/graph-editor)。要单独修改某个手势，可从以下源码开始。

| 任务           | 运行示例                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 管理节点与连线 | [图插件](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-plugin) · [元素生命周期](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-lifecycle) · [撤销重做](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-history)                                                                                                  |
| 选择或移动节点 | [选框基础](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=selection-basic) · [图选框集成](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=selection-graph) · [基础拖拽](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-basic) · [图节点拖拽](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-graph) |
| 从端口建立连接 | [基础连线](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=connect-basic) · [端口连线](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=connect-graph)                                                                                                                                                                                                       |
| 协调多个手势   | [基础缩放](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=zoom-basic) · [插件协同](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=interaction-coordinator)                                                                                                                                                                                                |
