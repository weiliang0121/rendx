# 自定义 mark 与 guide

在[柱状图示例](./getting-started)的基础上，添加两种图形：每根柱上的数值标签，以及整张图共用的目标线。也可以在 [Playground](https://weiliang0121.github.io/rendx/playground/chart/example.html?id=custom) 查看完整的扩展示例。

| 扩展  | 接收                           | 返回或更新                                   |
| ----- | ------------------------------ | -------------------------------------------- |
| Mark  | 行或系列、通道值、标度和坐标系 | `create()` 创建节点，`update()` 更新该节点   |
| Guide | 标度、坐标系和绘图区           | `build()` 返回节点描述，由图表按 id 管理节点 |

## 为各行添加数值标签

`MarkRow.values` 提供原始通道值。使用 `project()` 映射到标度空间，再用 `toScreen()` 得到画布坐标。下面的定义可用于快速开始中的 `month` / `sales` 数据。

```ts
import { Node } from '@weiliang0121/rendx-engine';
import type { TextShape } from '@weiliang0121/rendx-engine';
import { project, toScreen } from '@weiliang0121/rendx-chart-plugin';
import type { MarkDefinition } from '@weiliang0121/rendx-chart-plugin';

interface SalesRow {
  month: string;
  sales: number;
}

const valueLabel: MarkDefinition<SalesRow> = {
  type: 'value-label',
  traits: { pickable: false },
  create: () => Node.create('text', { fill: '#334155', fontSize: 12, textAnchor: 'middle' }),
  update(node, row, ctx) {
    const point = toScreen(ctx, project(ctx.scales.x, row.values.x), project(ctx.scales.y, row.values.y));
    if (!point) {
      node.setVisible(false);
      return;
    }
    node.setVisible(true);
    (node.shape as TextShape).from(String(row.values.y), point[0], point[1] - 6);
  },
};
```

对快速开始中的 `chart` 注册定义并添加子层。标签可能超出绘图区上沿，因此在标签子层关闭 plot 裁剪。

```ts
chart.register(valueLabel);
chart.addMark({ type: 'value-label', id: 'label', clip: false });
chart.render();
app.render();
```

直接使用 `chartPlugin()` 时，可在 `marks` 注册定义，在 `children` 选择已经注册的类型。若只需调整柱的填充色等内置样式，使用 `createBarMark()` 等工厂。

### 系列 mark

使用 `SeriesMarkDefinition<T>` 并设置 `series: true`。每次 `update(node, rows, ctx)` 接收一个系列的行。读取这类节点用 `chart.seriesNodesOf(id)`；逐行节点用 `chart.nodesOf(id)`。运行时的节点复用、分组和过渡见[图表架构](./architecture)。

## 添加目标线

沿用上文导入的 `project()`，根据标度和绘图区计算目标线的位置。为同一条 guide 中的输出分配稳定且唯一的 id，使用 `layer` 指定叠放层。下面的实现用于直角坐标。

```ts
import type { CustomGuideOptions } from '@weiliang0121/rendx-chart-plugin';

const targetGuide: CustomGuideOptions = {
  type: 'custom',
  id: 'target',
  build(ctx) {
    const value = 16;
    const y = project(ctx.scales.y, value);
    if (y === undefined) return [];

    const [, py] = ctx.coord.map(0, y);
    return [
      {
        id: 'line',
        layer: 'guides',
        attrs: { stroke: '#64748b', strokeWidth: 1, strokeDasharray: '5,4' },
        geometry: { kind: 'line', x1: ctx.plot.x, y1: py, x2: ctx.plot.x + ctx.plot.width, y2: py },
      },
      {
        id: 'label',
        layer: 'labels',
        attrs: { fill: '#334155', fontSize: 10 },
        geometry: { kind: 'text', text: '目标 16', x: ctx.plot.x + 4, y: py - 6 },
      },
    ];
  },
};

chart.setGuides([{ type: 'axis', axis: 'x' }, { type: 'axis', axis: 'y' }, targetGuide]).render();
app.render();
```

`setGuides()` 替换当前 guide 列表。分面图收到面板自己的 `ctx.plot` 和 `ctx.coord`。`ctx.scalesFor?.(child)` 可查询指定 mark 子层的标度。隐藏 guide 时让 `build()` 返回空列表。

## 验证扩展

使用 `buildGuides()` 断言 guide 描述中的 id、坐标和属性。Mark 测试可以注册定义后调用 `chart.render()`，检查 `nodesOf()` 或 `seriesNodesOf()` 中的几何、属性与可见性。相关实现测试在 `packages/chart-plugin/tests/extend.test.ts`。
