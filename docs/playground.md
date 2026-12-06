# Playground

Playground 是引擎与图表的在线示例站。两节的结构完全一样：先是**目录页**，点进去是**一条一页**的用例页。

## 在线体验

**[打开 Playground →](https://weiliang0121.github.io/rendx/playground/)**

| 入口     | 地址                            | 内容                        |
| -------- | ------------------------------- | --------------------------- |
| 入口页   | `/playground/`                  | 两节的入口卡                |
| 基础示例 | `/playground/basic/`            | 目录页：43 条引擎与插件示例 |
| 图表示例 | `/playground/chart/`            | 目录页：27 张图表           |
| 色卡     | `/playground/palette/`          | 目录页：20 张色卡           |
| 图编辑器 | `/playground/basic/editor.html` | 全功能图编辑器（独立应用）  |

每条示例的地址就是它的身份：`example.html?id=box`，可以直接贴给别人。

## 一页里有什么

两节的用例页是同一份模板，固定四段：

1. **介绍**：标题 + 一句话说清这一页演示哪个机制。
2. **代码与渲染**：左右平分（中间那条可拖），左边 Monaco、右边画布；顶部 `Run` / `Reset`，`Ctrl/Cmd + Enter` 也能跑。
3. **说明**：这一页的取舍与易错点，写的是「为什么」，不是「画面上有什么」。
4. **上一 / 下一**：按目录顺序翻，不用每次退回目录。

页面骨架由 `playground/shared/src/example/` 统一渲染，`basic/` 与 `chart/` 各自只提供一份注册表和两行入口：

```text
playground/
├── index.html                  入口页
├── shared/src/
│   ├── example.css             两节共用的版式（@import base.css）
│   └── example/
│       ├── layout.ts           顶栏 + main，相对路径只取决于是哪一节
│       ├── page.ts             用例页：介绍 / 代码与渲染 / 说明 / 上一·下一
│       ├── catalog.ts          目录页：分节卡片
│       ├── runtime.ts          源码字符串 → 真执行（import 重写 + App 回收）
│       └── types.ts            Example / ExampleMeta
├── basic/
│   ├── index.html              目录页
│   ├── example.html            用例页（?id=<id>）
│   ├── editor.html             图编辑器（独立应用，自带 UI）
│   └── src/{registry,catalog,page}.ts + demos/*.js
└── chart/
    ├── index.html              目录页
    ├── example.html            用例页（?id=<id>）
    └── src/{registry,catalog,page}.ts + charts/*.js
```

## 外观与主题

Playground 的界面不是自己一套配色：中性色逐条拄 docs 站点（`docs/.vitepress/theme/style.css`），**明暗两档都有**，顶栏右上角那个按钮就是切换器。有一个用例把两边的 11 个色值逐条比，`shared/tests/theme.test.ts` 盯着——任一边单独改色都会红。

「跟随文档网站」在这里是字面意思：偏好存在 VitePress 那个键里（`vitepress-theme-appearance`，值 `light` / `dark` / `auto`）。docs 与 playground 同源，所以在 docs 里点过浅色，进来 playground 就是浅色，反之亦然。没存过值时也跟 docs 走——docs 配的是 `appearance: 'dark'`，所以**第一次进来是深色**；要改默认就改 `playground/public/theme-boot.js` 里的 `FALLBACK`。

首帧不白闪的代价是一个同步脚本：`playground/public/theme-boot.js` 在 `<head>` 里按普通 `<script>` 引入（不能改成 `module`，那会等解析完才跑）。它放 `public/` 而不是 `src/`，是因为 Vite 只打包 module 脚本，写在 `src/` 里的普通脚本构建后会指向不存在的路径。

画布按节分两档。**basic 那一节仍把画布当纸**（`--paper`，两档都是白底）：那些示例的颜色是按白底写死的，画布跟着变会让线条和标签都看不见。**chart 那一节跟着主题走**——画布底、绘图区、边线、网格、轴、标签、系列色全部来自一组 `--chart-*` 变量，示例在每次重建时用 `chartTheme()` 把它们读成字面值（2D 上下文不认 CSS 变量）。切主题时用例页会用当前编辑器内容重跑一次，所以换的是真的另一套颜色，而不是加载那一刻的快照。

深色那份不是把浅色取反：绘图区比画布**亮**一点、网格比绘图区再亮一点，层级仍靠明度差表达，只是方向反过来。系列色也跟主题走，但换的不是色相：默认色是色卡 `mono.radix-gray-dark` 的一列明度台阶，深色纸取亮的七档、浅色纸取暗的七档（`defaultSeries()`，选好的两段在插件里，见 [色卡与配色](/chart/palette)）。所以同一张饼图在白底上是「深→浅」、在深底上是「浅→更深」，代表第几类的顺序没变。编辑器那边换的是底色（`#fff` / `#171717`），语法高亮规则仍用 Monaco 自带的 `vs` / `vs-dark`，不另写一套。图编辑器（`basic/editor.html`）是独立应用，自己的深色界面与这套变量无关。

## 示例源码就是跑的那一份

每条示例是一段独立的可执行源码，写标准 `import {…} from 'rendx-*'`：编辑器里显示它、`Run` 执行它、`Reset` 恢复它。运行时把 import 换成对注入模块的引用再执行，能 import 的包只有 workspace 里那 10 个；写了别的包名会在执行前报错，而不是静默变成 `undefined`。

示例里的 `container` 是注入的画布容器，`new App({width, height})` 决定画布尺寸。**尺寸写死在示例里**，不读容器大小——这是「给定宽度」的前提；窄屏下画布因此可能横向滚动，拖动中间的分栏条可以把空间让给画布。

除了 `container`，示例还能拿到 `chartTheme()`（当前主题的一组颜色）和 `./data/<name>.js`（仓库里的真实数据）。这两样**只有 playground 有**，示例里都带注释说明，别把它们当成 rendx 自带的 API。

## 图表示例的数据

图表示例画的是**真实数据**，不是编出来的正弦波：

| 文件（`shared/src/data/`） | 内容                                           | 来源                                               |
| -------------------------- | ---------------------------------------------- | -------------------------------------------------- |
| `gistemp.js`               | 1880–2017 逐月全球气温距平，1644 行            | NASA GISS，经 Observable Plot 的示例数据整理       |
| `penguins.js`              | 帕尔默群岛 344 只企鹅的 6 项测量               | palmerpenguins（CC0）                              |
| `barley.js`                | Minard 1931–32 大麦试验：10 品种 × 2 年 × 6 站 | vega-datasets 的 `barley.json`                     |
| `stocks.js`                | 五家科技公司 2000–2010 月末收盘价，560 行      | vega-datasets 的 `stocks.csv`                      |
| `morley.js`                | Morley 1882 年的光速测量：5 次实验 × 20 次     | observablehq/plot 的示例数据                       |
| `gapminder.js`             | Gapminder 2005 年截面，62 个国家               | vega-datasets 的 `gapminder.json`                  |
| `us-state-age.js`          | 美国 12 个人口大州的年龄结构，9 个年龄段       | observablehq/plot 的示例数据（美国人口普查局估计） |

每个文件头都写了出处 URL、原始字段与做过的整理（改列名、取子集、换日期格式），许可见上游仓库。取的是 d3 / Observable / vega 那批示例用的同一份数——“演示数据”不该是只有绘制者自己认识的数字。

**聚合在示例里做，不写进数据文件。** 折线图把 1644 条月记录聚合成逐年均值、柱状图聚合成十年均值、箱线图先滤掉 2 行没有体重的企鹅——这些都是调用方的口径决定，数据文件只提供行。这与「窗口 / 聚合是用户策略」是同一条边界。

示例里写 `import rows from './data/penguins.js'` 就行：运行时用 `import.meta.glob` 把 `shared/src/data/*.js` 预先收齐，再把这条 import 换成对注入表的引用（和 `rendx-*` 的包名改写是同一处）。文件名写错会在执行前报错并列出可用的——不会静默变成 `undefined`。加一份数据：写一个默认导出行数组的模块，文件头注明出处，然后就能 import。

## 基础示例

### 基础渲染

| 示例                                                                                                          | 说明                                                                                 |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [基础图形 Basic Shapes](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=basic-shapes)   | 一次建出圆、矩形、直线、文字四种基础图元：样式在创建时给全，几何交给 shape.from。    |
| [圆角矩形 Round Rect](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=round-rect)       | 圆角矩形：外框由 shape.from 定，圆角单独走 options，统一半径与逐角半径是两种写法。   |
| [虚线样式 Dash Patterns](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=dash-patterns) | strokeDasharray 用一串数字控制描边节奏，同一套图案既能画虚线，也能画闭合轮廓的点线。 |
| [自由路径 Path Shape](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=path-shape)       | 把 SVG 路径字符串直接当图形数据用：手写贝塞尔画心形，循环拼 L 指令画螺旋。           |

### 定位与变换

| 示例                                                                                                  | 说明                                                                                   |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [变换分组 Transform](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=transform) | 一组图形放进 Group，整组位置由 group 的一次 translate 决定，子图形只写相对原点的坐标。 |
| [层叠顺序 Z-Index](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=z-index)     | 绘制层级由 z 单独控制，与加入场景的先后无关：重叠区域里谁压在上面看 z 的大小。         |
| [符号图元 Symbol](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=symbol)       | 同一个 symbol 图元切换多种预设形状，尺寸只给一个数，形状名走 options。                 |
| [图片节点 Image](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=image)         | 用 URL 建图片节点：shape.from 一次给地址与目标矩形，解码完成后自动补上像素。           |

### 场景图

| 示例                                                                                                            | 说明                                                                                   |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [场景树 Scene Tree](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=scene-tree)           | Group 套出三层结构：find 做深度查找、path 打印层级链，屏幕坐标由整条链累加。           |
| [多图层 Multi-Layer](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=multi-layer)         | App 构造时用 layers 声明 background 与 content，再按 getLayer 取回两条画布分别挂内容。 |
| [显示开关 Visibility](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=visibility-toggle)  | 用 display 读状态、setDisplay 翻转显隐，节点状态改完即生效，不经场景增删。             |
| [指针事件 Pointer Events](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=pointer-events) | setPointerEvents(false) 把节点从命中测试里摘出去：点击穿透到下层，节点照样绘制。       |
| [太阳系 Solar System](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=solar-system)       | 公转拆成两级 Group：旋转层管角度、平移臂管半径，屏幕坐标由世界矩阵层层合成。           |

### 事件与交互

| 示例                                                                                                            | 说明                                                                                      |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [交互悬停 Hover](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=interactive-hover)       | 六个矩形各绑 pointerenter、pointerleave、click：回调只改渲染属性再显式重绘。              |
| [拖拽交互 Drag & Drop](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-drop)         | 拖拽拆成按下记偏移、移动改 translate、松开收尾三段，移动与松开挂在 scene 上而不是节点上。 |
| [事件冒泡 Event Bubbling](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=event-bubbling) | 嵌套 Group 上同时注册捕获与冒泡监听，点击内层圆时事件按捕获、目标、冒泡穿过父子链。       |

### 图形与数据

| 示例                                                                                                                | 说明                                                                              |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [扇形与弧 Sector & Arc](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=sector-arc)           | 扇区按占比累加角度拼成整圆，同一个 sector 靠 innerRadius 在饼图与环形图之间切换。 |
| [多边形与曲线 Polygon & Curve](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=polygon-curve) | 多边形与曲线都从点集生成：顶点由角度和半径算出，平滑与否交给 options。            |
| [面积图 Area Chart](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=area-chart)               | area 接收上下两条边界线并填充两者之间，两条边界另有 curve 节点单独描边。          |

### 视觉属性

| 示例                                                                                                        | 说明                                                                               |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [渐变 Gradient](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=gradient)             | attrs.gradient() 把线性或径向渐变挂到节点上，用 type、direction 与 stops 描述。    |
| [静态裁剪 Clip Path](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=static-clip)     | attrs.clip() 用一段路径数据裁剪节点：路径之外的绘制被丢弃，裁剪路径本身不显示。    |
| [自定义数据 Custom Data](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=custom-data) | 业务字段挂在节点的 data 上：柱子存产品名、销量与增长率，点击时从节点读回这些字段。 |

### 动画

| 示例                                                                                                                  | 说明                                                                                          |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [平移与缩放 Translate](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=translate-animation)     | 先 useTransform 开变换通道，再用 transform.translate 与 scale 挂上时长、缓动与 repeat。       |
| [旋转动画 Rotate](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=rotate-animation)             | 整组图形放进 Group 统一旋转：rotate 从 0 到 2π，linear 加 repeat 让转动匀速不停。             |
| [属性动画 Attribute](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=attribute-animation)       | 样式属性也能补间：attrs.transform.attr 把 opacity、fill、stroke 指向目标值再串时长。          |
| [缓动对比 Easing Showcase](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=easing-showcase)     | 十种缓动排成十条轨道：同样的距离、同样的时长、同一个 translate 动画，只换 easing 名字。       |
| [扇形生长 Sector Animation](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=sector-animation)   | 饼图与环图的入场动画：扇形先建成零张角，再把 endAngle 补间到目标角，delay 递增依次展开。      |
| [仪表盘 Arc Gauge](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=arc-gauge)                   | 用 arc 拼刻度仪表：底层三段低透明度弧当区间，上层粗弧从零张角补间到目标比例。                 |
| [裁剪揭示 ClipBox Animation](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=clipbox-animation) | 四种方向的裁剪揭示：开启裁剪框变换后用 direction 指定从左到右、从右到左、从上到下、从下到上。 |

### 引擎特性

| 示例                                                                                                            | 说明                                                                                   |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [场景序列化 Serialization](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=serialization) | 把挂载后的场景交给 app.toJSON() 导出成普通对象，按图层数组看结构。                     |
| [插件系统 Plugin](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=plugin)                 | 一个只带 install 与 dispose 的普通对象就是插件：app.use 注册，安装时能操作同一个 app。 |
| [随机圆 Random Circles](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=random-circles)   | 循环里批量建 circle 节点并逐个入场景，最后统一 render 一次。                           |

### 插件 · 图

| 示例                                                                                                                    | 说明                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [图插件 Graph Plugin](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-plugin)               | createNode 与 createEdge 声明节点和边类型，交给 graphPlugin 管生命周期与依赖。       |
| [元素生命周期 Element Lifecycle](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-lifecycle) | 按步推进对比三种更新：只改坐标走平移、改数据触发重建、删节点要先处理挂在它上面的边。 |
| [撤销重做 Element History](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=graph-history)         | historyPlugin 在每次改动前存一份快照，undo 与 redo 把图元素连同边一起回滚。          |

### 插件 · 选框

| 示例                                                                                                                | 说明                                                                                     |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [选框基础 Selection Basic](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=selection-basic)   | selectionPlugin 统一处理点选、Shift 多选与空白拖拽框选，业务侧只订阅事件。               |
| [图选框集成 Selection Graph](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=selection-graph) | 把选框装到图场景上：hitDelegate 把命中上抛到带 selectable 标记的分组，节点和边都能选中。 |

### 插件 · 拖拽

| 示例                                                                                                      | 说明                                                                                  |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [基础拖拽 Drag Basic](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-basic)   | 拖拽插件挂在纯引擎场景上：threshold 决定起拖、constraint 的 bounds 把位移夹在画布内。 |
| [图节点拖拽 Drag Graph](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=drag-graph) | 图插件建卡片与贝塞尔边，拖拽插件在其上移动节点，边按依赖自动重算。                    |

### 插件 · 连线

| 示例                                                                                                          | 说明                                                                           |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [基础连线 Connect Basic](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=connect-basic) | 连线插件接管手势：把整个节点组标成可连接，从一个节点拖到另一个节点就成一条边。 |
| [端口连线 Connect Graph](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=connect-graph) | 卡片带左右端口，连线插件按边类型自动建边，再配合拖拽插件就成了可编辑流程。     |

### 插件 · 缩放

| 示例                                                                                                    | 说明                                                                            |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [基础缩放 Zoom Basic](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=zoom-basic) | 缩放插件接管滚轮与拖拽平移，minZoom、maxZoom 限定区间，缩放方法由外部按钮调用。 |

### 插件 · 协同

| 示例                                                                                                                              | 说明                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [插件协同 Interaction Coordinator](https://weiliang0121.github.io/rendx/playground/basic/example.html?id=interaction-coordinator) | 五个插件同时在场：元素用 traits 声明能力，端口由函数解析，指针流靠通道锁分配。 |

## 图表示例

### 基础标记

| 示例                                                                                                              | 说明                                                                        |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [柱状图 Bar](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar)                           | 类别轴 + 基线 0：柱宽来自 band 标度的 bandwidth()，y 域由数据聚合。         |
| [折线图 Line](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line)                         | 单系列 24 点，t=8、9 连续缺值断成 2 段；一个系列只有一个节点。              |
| [多系列折线 Multi Series](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line-multi)       | 三条线各一个子层、共用一把 y 尺子；curve 分别是 linear / cardinal / step。  |
| [面积图 Area](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=area)                         | 同一份数据换 markType：上边界沿 y、下边界沿基线 0，缺值处上下一起断。       |
| [堆叠面积 Stacked Area](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=area-stacked)       | 行上同时给 y（上界）与 y0（下界）：三层各一个 area 子层，共用一个标度实例。 |
| [点图 Point](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=point)                         | 逐行 mark：24 行 = 24 个节点，缺值那 2 行不画但节点还在。                   |
| [气泡图 Bubble](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bubble)                     | x / y 之外再挂 size 通道：半径由标度的 range 给定，sqrt 让面积正比于数值。  |
| [横向条形图 Horizontal Bar](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar-horizontal) | valueAxis: x —— 值轴走 x、类别轴走 y，同一份数据换个方向读。                |
| [堆叠柱 Stacked Bar](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=bar-stacked)           | y 是这一段的顶、y0 是底：baselineOf 先读行上的 y0，段宽仍来自同一个带宽。   |

### 极坐标

| 示例                                                                                         | 说明                                                                                                |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| [饼图 / 环形 Pie](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=pie) | 极坐标 + 扇形：角度取自 [x0, x] 的累计区间，半径取 y 标度 range 两端；命中按角度区段判。            |
| [玫瑰图 Rose](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=rose)    | 同一角度、半径由值决定：同一个 arc mark，radius: 'value' 就在这里；带三圈参考线。                   |
| [雷达图 Radar](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=radar)  | 角度轴是类别轴、半径轴是 0–100：折线加 closed 就是多边形，顶点用 point 子层（尺寸、环、轴自己画）。 |

### 组合与统计

| 示例                                                                                                | 说明                                                                     |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [组合图 Compose](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=compose)     | 柱读 v 看左轴、线读 rate 看右轴：两个子层各持节点表与 join。             |
| [箱线图 Box](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=box)             | groupBox 出五数概括，一个节点一条 path 画完箱、须、中位线与异常点。      |
| [小提琴图 Violin](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=violin)     | groupViolin 出密度轮廓 + 五数：一条闭合 path 画轮廓，内箱复用 box 子层。 |
| [误差棒 Error Bar](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=errorbar)  | σ 固定、只有 n 在变：95% 区间按 1/√n 收缩，竖线 + 两端帽一条 path。      |
| [坐标轴与网格 Guides](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=guides) | axis / grid / legend 三个 guide：显式尺寸、无文本测量、标签数由像素定。  |
| [越界裁剪 Clip](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=clip)         | 固定 y 域只到 80、数据到 95：默认裁在 plot 内，关掉就盖到坐标轴上。      |
| [矩形网格 Facet](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=facet)       | 按地区切成六格：每格一套节点与轴，格数变化时格 rect 与标度一起逐帧变形。 |

### 标度与窗口

| 示例                                                                                          | 说明                                                                           |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [对数轴 Log Scale](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=log) | 值跨四个数量级：对数轴 + 显式刻度值（1k / 10k / 100k），网格与标签共用同一组。 |
| [窗口 Window](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=window)   | 4000 行、一屏只建 240 多行：换 x 的域，overscan / pad 让跨边界的那一段不断线。 |

### 过渡与动画

| 示例                                                                                                    | 说明                                                                                              |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [过渡动画 Transition](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=transition) | 四幕：换值 → 8 根退场 → 8 根进场 → 值换回来。进出淡 opacity，值变化插的是数据（几何仍然算出来）。 |
| [长度变化 Reflow](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=reflow)         | 4 根 ⇄ 8 根来回：默认的 follow——柱子边变窄边滑到新槽位，轴、网格、标签同步；离场柱淡完才摘。      |
| [折线数据过渡 Series](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=line-flow)  | 四幕：换值 → 多一个月 → 少两个月 → 换回来。线按点插值，点跟着走，新点落在目标值上。               |
| [悬停提示 Tooltip](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=tooltip)       | 指针停在哪一列就报那一列的两个指标：命中靠 invert 反推，不要求压住柱子；准线吸在命中行上。        |
| [刷选 Brush](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=brush)               | 拖出一段区间：框钳在 plot 内，松手时按数据算出选中了哪些行，并给出反解出来的数值区间。            |

### 扩展

| 示例                                                                                                        | 说明                                                                                                 |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [自定义 mark 与 guide Custom](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=custom) | 两个扩展点各写一个真东西：柱顶数值标签（mark）与目标线加标注（guide）。教程见[这里](/chart/custom)。 |

## 色卡

[色卡页](https://weiliang0121.github.io/rendx/playground/palette/) 不按「一条一页」走——色卡要摆在一起才比得出来。

两组：d3 的定性色（Category 10 / Observable 10 / Tableau 10 / Set 1-3 / Paired / Accent / Dark 2 / Pastel 1-2，外加 ColorBrewer 的 Greys），以及 Radix / Tailwind / IBM Carbon 三套设计系统的黑白灰阶，再加一张从深色仪表盘截图上逐点取色得到的五档。

色值全部抄自各家公开源码，出处写在每张卡右下角；页面不生成、不插值、也不调色。点色块复制单个值，点「复制数组」复制整条。为什么要抄而不是生成、以及深色界面为什么五档就够，写在 [色卡与配色](/chart/palette)。

图片版在同一份文档里：`docs/public/palette/` 下三张 PNG 由 `node scripts/palette-cards.mjs` 生成，数据读的是已构建的插件，所以图和页面的值不会漂开。

## 加一条示例

1. 把源码放进 `basic/src/demos/` 或 `chart/src/charts/`（写标准 `import`，结尾 `return app` 可选）。
2. 在对应 `registry.ts` 里加一条：`id` / `title` / `group` / `summary` / `notes` / `code`。
3. 目录页、上一 / 下一、URL 都会自动带上，不用改 HTML，也不用改 `vite.config.ts`。
