# rendx-chart-plugin

## 概述

图表层：`data → scale → coord → mark`。输入是一组行（任何对象）加编码，输出是引擎的节点。
每帧三遍，顺序不能换：**域**（全量数据聚合 domain）→ **窗口**（由 x 的 domain 推出这次建节点的区间）
→ **值**（窗口内的行按通道解析原始值，交给 mark 换几何）。整体说明见 `docs/chart/architecture.md`。

## 依赖层级

插件层（依赖 `rendx-engine`、`rendx-core`、`rendx-ease`）。

## 目录

| 目录                            | 内容                                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/plugin.ts`                 | 编排（约 1,670 行）：域 / 窗口 / 值三遍、join 与节点池、子层与面板、逻辑命中、对外 API；三块子系统在下面几行      |
| `src/options.ts`                | 公开选项类型（`ChartPluginOptions` 等），零运行代码；子系统也读它，而它不 import 任何插件代码                     |
| `src/transition/`               | `engine.ts`：marks 的进 / 退、值过渡、标度重排（一条时间轴）；`layout.ts`：指纹与 plot 插值（纯函数）             |
| `src/guide/renderer.ts`         | guide 节点生命周期：求值 → 按 id 复用 → 进出过渡；`guide/` 其余文件是纯求值                                       |
| `src/interaction/controller.ts` | 提示与刷选框的节点 + 指针状态机；`hit.ts` / `brush.ts` / `tooltip.ts` 仍是纯计算                                  |
| `src/internal/`                 | `state.ts`（`MarkCell` / `FacetPanel` / `Fade` 等共享形状）、`node.ts`（opacity 四件套）、`dpr.ts`                |
| `src/channel/`                  | 按字段取原始值、域聚合、join、窗口区间                                                                            |
| `src/scale/`                    | band / point / linear / log / pow / time / ordinal / sequential / 量化分辨率、过渡插值                            |
| `src/coord/`                    | `cartesian`（恒等 + 平移）、`polar`（角度, 半径）                                                                 |
| `src/mark/`                     | `bar` `point` `line` `area` `arc` `box` `violin` `error`，外加 `base.ts`（`project` / `toScreen` / `baselineOf`） |
| `src/guide/`                    | `axis` / `grid` / `legend` / `custom` 四种引导与刻度生成                                                          |
| `src/interaction/`              | 逻辑命中（`invert` + 二分）、tooltip 排版、刷选                                                                   |
| `src/stat/`                     | 箱线 / 误差 / 小提琴的统计量（与绘制分开，可单测）                                                                |
| `src/format/`、`src/time/`      | 数字 / 时间格式化、时间刻度与区间                                                                                 |
| `src/palette/`                  | 内置色卡（借值、不插值）与系列默认色                                                                              |
| `src/text.ts`                   | 文本宽度估算（不测量）                                                                                            |

## 公开 API

入口 `src/main.ts`，全部导出都在那里。

```js
chartPlugin({data, key, channels, coord, markType, guides});
// 或组合：children: [{type: 'bar'}, {type: 'line', scales: {y: rightScale}}]
```

### ChartPluginOptions

| 属性                    | 说明                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `data`                  | 初始数据（行对象数组）                                                                                                         |
| `key`                   | 行身份，默认按数组下标；内容相同的新对象应得到同一个 key                                                                       |
| `channels`              | 通道 → `{field, scale, baseline, type}`；标度传**工厂**（`domain => bandScale(...)`）表示域随数据走                            |
| `encoding` / `scales`   | 旧写法：通道 → 字段名 / 通道 → 标度，等价于写进 `channels`                                                                     |
| `coord`                 | 坐标系，如 `cartesian(plot)`、`polar({plot, startAngle, endAngle})`                                                            |
| `markType`              | 单子层用哪个 mark，默认 `bar`                                                                                                  |
| `children`              | 多 mark 叠加，按声明顺序绘制；子层的 `encoding` / `channels` / `scales` 覆盖图级（双轴的唯一入口）                             |
| `series`                | 系列通道名，默认 `series`；数据里没有就整张图算一个系列                                                                        |
| `window`                | 按 x 的 domain 推建节点的区间，`overscan` / `pad` 补边界邻点                                                                   |
| `performance.maxParked` | 节点池容量（默认不限）                                                                                                         |
| `guides`                | `axis` / `grid` / `legend` / `custom`，每次 `render()` 按当时标度重算、按 id 复用                                              |
| `clip`                  | 是否把 marks 裁到 plot，默认 `true`                                                                                            |
| `transition`            | 进场 / 退场的透明度过渡（`update` 是数据过渡，另由子层记录驱动）                                                               |
| `facet`                 | 矩形网格；`scales: 'shared' / 'free'`                                                                                          |
| `tooltip` / `brush`     | 不传就不装指针监听、不占 `pointer-exclusive` 通道                                                                              |
| `marks`                 | 额外注册的 mark 定义                                                                                                           |
| `warnings`              | 配置问题要不要在控制台说一句，默认 `true`；只报「一定画不出来」的三类（无 `coord`、无 x/y 通道、通道无 `scale`），每条只报一次 |

## 约定（改代码前先看这几条）

- **五层，不是三层**：`chart:grid/marks/labels/guides/overlay` 声明 zIndex 0–4，被 `default` 占的 0 顶开后实际是 1–5。
  五层都是 `independentTransform = true`；只有 `chart:marks` 接指针。
- **不测量文本**：轴带 `size`、`tickLength`、`label.offset`、图例 `itemWidth × itemHeight`、facet `titleHeight`
  全部由调用方给定。尺寸是输入，不是估值。
- **逻辑命中**：读标度与数据（`invert` + 二分），不依赖节点包围盒，也不看指针下面是哪个节点。
- **改几何只走 `shape.from()` / `options()`**，不要补 `node.setDirty(true)`：`from()` 自己置 `needUpdate`，
  `Node.sign()` 会把它汇总进层的 `sign()`。绕过 `from()` 直接写 `shape.x` 才会让包围盒停在旧值。
- **`scale` 在类型上是可选的，漏写会报一句**：通道没标度 → 节点建出来但 `visible = false`；没有 `coord` → 不建 cell。
  两者都在 `render()` 时 `console.warn` 一次（`warnings: false` 关掉）。判据是每个子层生效的那张表，不是图级那份。
- **不实现 `serialize` / `deserialize`**：节点是数据的投影，快照要存输入。五层因此也不进 `app.toJSON()`。
- **覆盖层节点常驻，显隐只切 `display`**：提示框、准线、刷选框建一次就挂在 `chart:overlay` 上，
  收起是 `setDisplay(false)` 而不是摘层（与 `selection` 的框选矩形、`connect` 的预览线同一条约定，
  见 `docs/guide/overlay-nodes.md`）。`brushNode` / `tooltipNodes` 只报「现在画着」的节点，
  没显示就是 `null` / `[]`；它们与 `brushSelection`（选出了哪些行）是两件事。
  刷选框的样式每次绘制从当前 `brush` 配置取，不缓存第一帧的值。
- **一个 App 只装一个 chart**：`App.use()` 按名字去重，第二个只会 `console.warn` 后跳过；多图 = 多个 App。
- **一个图表 App 七张全尺寸画布**（`default` + 五层 + 事件层），800×600 @ DPR 2 约 51 MiB 位图。

## 测试

`tests/` 41 个 `.test.ts` 文件、659 条用例（另有 `fixtures/`、`helpers/` 两个非测试目录；本包无独立测试脚本，走根目录 `pnpm test`）。
按主题分文件：`chart-plugin`（装载 / join / 窗口）、`mark`、`guide`、`guide-renderer`（属性 / 复用 / 换层 / 退场）、
`interaction`、`scale`、`stat`、`polar`、`transition`、`series-transition`、`facet`、
`invalidation`（改几何后包围盒与重绘）、`backends`（canvas 录 draw 调用 vs SVG 读属性，逐节点比对）、
`extend`（自定义 mark / guide）、`palette`、`warnings`（配置问题的提示：报什么 / 报几次 / 怎么关）。

跨包测试读的是 `dist`（`rendx-engine` 的入口是 `dist/main.cjs`）：改 `packages/engine/src` 后必须
`pnpm --filter rendx-engine build` 才生效；改本包 `src` 后 playground 也要重新 build。

## 文档

`docs/chart/architecture.md`（机制）、`boundaries.md`（与其他插件共存、不做什么）、
`custom.md`（自定义 mark / guide）、`palette.md`（色卡）、`../playground.md`（示例页）。
