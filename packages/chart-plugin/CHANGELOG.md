# @weiliang0121/rendx-chart-plugin

## 0.3.1

### Patch Changes

- [#20](https://github.com/weiliang0121/rendx/pull/20) [`f4fba2b`](https://github.com/weiliang0121/rendx/commit/f4fba2b618e8d0ea3230bcb7aac52fb8ae7fc7c6) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复 `boxStats()` 在小数恰好落于 1.5 倍四分位距边界时误报离群点的问题。箱须保留边界上的实际观测。

- [#20](https://github.com/weiliang0121/rendx/pull/20) [`f4fba2b`](https://github.com/weiliang0121/rendx/commit/f4fba2b618e8d0ea3230bcb7aac52fb8ae7fc7c6) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复图表会话更新时仅调整通道或标度的对象属性顺序却丢失刷选的问题。等价的图形与子层配置会复用原节点，分类域等数组仍按顺序比较。
- Updated dependencies [[`f4fba2b`](https://github.com/weiliang0121/rendx/commit/f4fba2b618e8d0ea3230bcb7aac52fb8ae7fc7c6)]:
  - @weiliang0121/rendx-core@0.3.1

## 0.3.0

### Minor Changes

- [#17](https://github.com/weiliang0121/rendx/pull/17) [`f2a70f3`](https://github.com/weiliang0121/rendx/commit/f2a70f390f2e43af07ead104477a140e7abc35f6) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 绘图请求支持按顺序筛选、排序、截取、聚合、堆叠、分箱、计算派生列、宽长表转换和窗口计算。`prepareChartRequest()` 可以在多次排版时复用结果行，`applyChartTransforms()` 可单独处理可信数据。

  自动布局会为长类别名选择角度和密度，按可用空间安排图例，并通过 `diagnostics` 返回排版变化或冲突。固定绘图区和显式刻度策略仍优先。数值刻度新增 `compact: 'zh' | 'si'`，可统一整轴的缩写单位。

  `channels.color` 现在会为柱和点分类填色，折线和面积在没有指定系列时用它分组。用 `theme.colorDomain` 固定跨图颜色。原先把 `color` 当作普通数据通道的配置，请为该通道换名以保留原有绘制方式。

  柱图新增 `grouped` 选项，可按 `color` 分类并排绘制。分组色域外的行不参与命中、键盘浏览和刷选。新增 `heatmap` 标记和 `waterfall` 变换，分别用于二维数值分布和逐笔累计。两种坐标方向的分组柱图和热力图均支持交互提示与静态导出。

  更新数据时，带状标度和点标度上的数字类别直接切换到目标类别，避免折线和面积在过渡中断开。

  新增 `createChartSession()` 和 `chartPatchSchema`。宿主可在同一张图上按键更正、追加和删除内联行，替换图形、主题或布局。`safeUpdate()` 在输入无效时返回字段路径，保留原图。

  新增 `createChartStream()` 和 `chartStreamEventSchema`，支持分块读取 UTF-8 或文本形式的 NDJSON 事件、跳过错行和跨轮次续写。修复过渡结束后空图残留的刻度和分面重排时的跳位。

  密集系列更新时，默认行键直接按下标查询，业务键共用一张映射表。减少重建行索引的开销，保留原始下标和重复键的首次匹配规则。

  ESM 构建拆分渲染、请求、图形和变换代码，按需导入可移除未用部分。通过包名导入，部署时保留完整的 `dist` 目录。CJS 仍为单文件。

### Patch Changes

- Updated dependencies [[`f2a70f3`](https://github.com/weiliang0121/rendx/commit/f2a70f390f2e43af07ead104477a140e7abc35f6)]:
  - @weiliang0121/rendx-engine@0.7.1

## 0.2.0

### Minor Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 新增可选的 accessibility 配置。交互图提供名称、摘要与逐行键盘浏览，SVG 导出复用名称和摘要。触控刷选忽略次触点，取消时保留已确认的选区。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 新增 `chartFromSpec()` 和 `compileChartSpec()`，支持用字段名、内置图形、标度与坐标配置图表。组合图可为同类图形分别设置样式，显式域在空数据时也能生成标度。

  修复共享分面中子层的域不一致、更新布局后查询到旧标度、恒等标度开启窗口时丢行、子层无法单独启用裁剪，以及小提琴图按组归一化时仍依赖共享峰值的问题。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 新增图表工具的 JSON Schema、结构化输入校验和带字段路径的错误结果，支持浅色、深色和自定义主题。Node.js 和浏览器均可导出 SVG，浏览器还可合成 Canvas 或导出 PNG。

  同一 App 可通过不同的 `id` 安装多张图表，分别更新、交互和卸载。修复数字键与同名字符串键导致图元命名冲突的问题。

  `ChartPlugin.name` 和 `ChartPlugin.layers` 改为只读属性。创建图表时用 `id` 指定实例，避免安装后再改名。具名图表的层名随实例变化，类型从固定字符串联合扩展为 `string`。需要定位图层时，读取实例的 `layerNames`。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 新增 ChartRequest 绘图请求和配套 JSON Schema，支持引用宿主提供的数据集、复用只读快照，并根据画布尺寸自动计算绘图区、轴标签和图例位置。数值轴可用 JSON 声明千分位、百分比、精度和前后缀，默认悬停提示跟随对应轴的数值或 UTC 时间格式。原有 ChartSpec 和显式布局继续可用。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 气泡半径按连续标度转换数字字符串。系列与分面拒绝对象和数组分组值，并指出具体行和字段。连续窗口按面板与系列补齐折线和面积的邻点，避免窗外线段进入相邻面板。

  时间轴按 UTC 区分日内时刻，显式毫秒步长也会生成时间标签。声明式配置和 JSON 新增 `tick.format`，支持 `HH:mm` 等五种时间格式。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 直角坐标的线性折线和面积图可通过 `sampling: 'minmax'` 按像素列保留首尾与极值，缩短密集数据的绘制路径。默认关闭，开启后保留缺值分段、原始数据域和逻辑命中。

  未配置过渡时，系列更新跳过逐行插值表。连续横轴的全量数据已按 x 升序且 x 无缺值时，直接沿用行顺序。

### Patch Changes

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复静止场景中的延迟动画、裁剪收尾、弧线和扇形动画的零值终点。文本属性变化后刷新测量与拾取范围。复用初始样式的节点独立保存顶层属性。

  Canvas 在低像素比下完整清屏。SVG 与图表静态 SVG 省略填充时留空，原先依靠默认黑色填充的图形请显式设置 `fill`。新增 `svgPaintAttributes()`，将填充与描边的重叠透明度对齐 Canvas。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复同名坐标轴、网格或自定义 guide 相互覆盖的问题。解析 `ChartRequest` 和 `ChartSpec` 时，若 `tooltip.hit.panel` 指向未配置的分面或非空数据中不存在的面板，错误路径会指明该字段。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 修复更新行或系列顺序后，复用图元仍按旧顺序绘制的问题。重排保留节点身份及正在退场的图元位置。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 按横轴类别筛选窗口并按类别顺序绘制系列，修复分面、基线和域类型更新后的刻度、空字符串面板与刷选取消行为。时序图自动编号为双向箭头留出空间。

- [#15](https://github.com/weiliang0121/rendx/pull/15) [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 新增 `AppConfig.lazyLayers` 和 `Layer.hasRenderer`。按需模式推迟创建空层的渲染器，保留图层顺序、拾取和快照行为。默认分配方式不变。图表静态导出在内部启用按需模式，跳过空层。
- Updated dependencies [[`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b), [`dcd3b5b`](https://github.com/weiliang0121/rendx/commit/dcd3b5b57e1bc67f2e458f5254b6473c9eeaec4b)]:
  - @weiliang0121/rendx-engine@0.7.0
  - @weiliang0121/rendx-core@0.3.0
  - @weiliang0121/rendx-ease@0.1.4

## 0.1.3

### Patch Changes

- [#10](https://github.com/weiliang0121/rendx/pull/10) [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d) Thanks [@weiliang0121](https://github.com/weiliang0121)! - 为 ESM 与 CommonJS 分别提供匹配的类型声明，修复 Node TypeScript 项目从 CommonJS 导入时的类型解析错误。
- Updated dependencies [[`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d), [`7c60a0c`](https://github.com/weiliang0121/rendx/commit/7c60a0c598696540bdddd483924e223639482c4d)]:
  - @weiliang0121/rendx-core@0.2.1
  - @weiliang0121/rendx-ease@0.1.3
  - @weiliang0121/rendx-engine@0.6.1

## 0.1.2

### Patch Changes

- `createArcMark({gap})` 为圆环扇区绘制像素等宽的平行缝。窄扇区按角宽缩小间隙，圆角沿切边计算。
- 修复轴、网格和图例在淡入后意外透明的问题。辅助元素的动画状态独立于配置样式，自定义 guide 淡入到指定的不透明度。

## 0.1.1

### Patch Changes

- [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40) - 响应 `app.clear()`：丢掉已离层的节点，并按同一份 spec 重画

  提示框 / 刷选框的池、guide 节点、过渡引擎里的引用全部作废；spec、编码、标度不动——它们是
  「要画什么」，节点是「已经画出来的那些」。只清不建的话，`clear()` 之后五个层都是空的，而
  `#cells` 仍指着旧节点：画面空白，控制台一句都没有，直到下一次改数据。

  `GuideRenderer.clear()` 顺带丢掉节点表：`render()` 按 id 复用，表里留着离层节点时它会以为
  「这个 id 已经有了」，于是只改样式、不重新挂层。

- [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617) - feat(chart): 首个公开版本

  以「一套场景 + 一份数据描述」为入口的图表插件，27 个示例页覆盖：

  - 直角坐标与极坐标（`arc` 扇区含圆角、环孔、整圆拆两段、玫瑰图；雷达用 `closed` 折线）
  - 20 个 mark：`bar` / `line` / `area` / `point` / `arc` / `box` / `violin` / `errorbar` 等，外加自定义 mark 扩展点
  - 过渡：普通 mark 的 `update` 按通道插值；系列 mark（`line` / `area`）按行 key 逐点插值，中间帧画的是真实中间值连成的路径
  - 三道 guide：轴（含对数轴、给定刻度）、网格、图例，外加自定义 guide 扩展点
  - facet 分格、`window` 大数据的逻辑过滤 + 映射、plot 裁剪（与 SVG 后端同一份语义）
  - 色卡：d3 定性色与四套设计系统灰阶，附 `sampleRamp`（按索引取样，不插值）

- [`af654d2`](https://github.com/weiliang0121/rendx/commit/af654d21063c4a1036fc1e2cf3efecf6cb609108) - 修好对数标度在负域上的 `nice()`

  `logNice()` 里「向下取整」对幅值做 `Math.floor`、再乘 `Math.sign(x)`，所以负数的取整方向
  反了：`[-90, -2]` 会被取整成 `[-10, -10]`——一个零宽的域。域宽为 0 之后 `map()` 走
  「平铺」分支，全负数据在对数轴上会被全部画在正中，而刻度数量算出来是 0。

  改为按符号分别扩边：正数用 `floor/ceil`，负数用 `ceil/floor` 再翻回符号，反向域同样
  保持方向。`[2, 90]` 仍是 `[1, 100]`、`[90, 2]` 仍是 `[100, 1]`、`[1, 100]` 不变；
  `[-90, -2]` 现在是 `[-100, -1]`。

  `nice()` 仍返回一把新标度，不就地修改入参。

- [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5) - chore: 包名迁到 `@weiliang0121` scope

  所有包从 `rendx-<name>` 改名为 `@weiliang0121/rendx-<name>`，内部依赖随之改名。API 没有因为这次改名发生变化。

  ## 升级

  把依赖与 import 里的包名换成带 scope 的：

  ```diff
  - import {App} from 'rendx-engine';
  + import {App} from '@weiliang0121/rendx-engine';
  ```

  不带 scope 的 `rendx-*` 停在迁移前的版本，不再更新。新旧包不要混装：两份 engine 同时存在时，`instanceof` 与场景身份都会对不上。

- Updated dependencies [[`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`043bc8b`](https://github.com/weiliang0121/rendx/commit/043bc8b57ab866a1da9a7889339d023d02771d40), [`989b24c`](https://github.com/weiliang0121/rendx/commit/989b24cc06d3b94f72c070dd12aedf3530566617), [`fd1da3c`](https://github.com/weiliang0121/rendx/commit/fd1da3c9a7de3d6660ad847c2f4184e8a2c5c568), [`eed6d92`](https://github.com/weiliang0121/rendx/commit/eed6d92d7e4acaa8cfbf866b2001047f9db25b98), [`a71136e`](https://github.com/weiliang0121/rendx/commit/a71136e70f8eea9b66b8b484c7e2aba55b609d03), [`cae8327`](https://github.com/weiliang0121/rendx/commit/cae8327c0e75335ca20a50bd5ab2cba8245669d5)]:
  - @weiliang0121/rendx-engine@0.6.0
  - @weiliang0121/rendx-core@0.2.0
  - @weiliang0121/rendx-ease@0.1.2
