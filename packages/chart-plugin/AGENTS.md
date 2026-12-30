# rendx-chart-plugin 维护指南

将行数据映射为引擎节点，并管理标度、标记、guide、布局、过渡与数据交互。

## 源码地图

| 入口                                                                                           | 职责                                     |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------- |
| [`plugin.ts`](./src/plugin.ts)、[`options.ts`](./src/options.ts)、[`types.ts`](./src/types.ts) | 公开配置、帧编排、数据域、窗口和节点表。 |
| [`channel/`](./src/channel/)、[`scale/`](./src/scale/)、[`coord/`](./src/coord/)               | 取值、域聚合、位置映射、窗口与 join。    |
| [`mark/`](./src/mark/)、[`guide/`](./src/guide/)、[`stat/`](./src/stat/)                       | 数据几何、参考元素和统计计算。           |
| [`transition/`](./src/transition/)、[`interaction/`](./src/interaction/)                       | 过渡、逻辑命中、tooltip 和刷选。         |

## 修改约束

- 先聚合全量域，再按 x 域计算窗口。子层覆盖自己声明的通道，其余共享图级标度。
- 类别窗口按横轴类别筛选行，系列按域顺序绘制并保留缺值断段。分面聚合与绘制使用原始行下标，空字符串是有效类别。
- 节点身份以行 key 或系列 key 为准。运行态按 mark 子层与面板隔离；进出窗口、退场中返回与销毁都须维持节点身份及层内顺序。
- mark 通过 shape.from() / options() 和 attrs 更新，线宽使用 strokeWidth。guide 由标度与显式布局尺寸求值。
- 图表声明五个独立变换的层。逻辑命中读取 offsetX/Y。启用刷选时注册指针锁，优先级为 25。

## 验证

从仓库根目录运行 `pnpm test packages/chart-plugin/tests`。 涉及真实渲染行为时运行 `pnpm test:pixel`。

| 测试                                                                                                                                                               | 覆盖内容                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| [`chart-join.test.ts`](./tests/chart-join.test.ts)、[`compose.test.ts`](./tests/compose.test.ts)、[`facet.test.ts`](./tests/facet.test.ts)                         | 标记复用、层叠和面板。       |
| [`window.test.ts`](./tests/window.test.ts)、[`channel.test.ts`](./tests/channel.test.ts)、[`scale.test.ts`](./tests/scale.test.ts)                                 | 域、候选行与标度。           |
| [`transition.test.ts`](./tests/transition.test.ts)、[`reflow-guides.test.ts`](./tests/reflow-guides.test.ts)、[`interaction.test.ts`](./tests/interaction.test.ts) | 过渡、同步布局与指针。       |
| [`pixel/chart.pixel.test.ts`](../../pixel/chart.pixel.test.ts)                                                                                                     | 真实 Canvas 2D 和 SVG 输出。 |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/chart/architecture.md) · [版本记录](./CHANGELOG.md)
