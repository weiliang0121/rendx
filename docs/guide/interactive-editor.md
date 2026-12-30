# 构建交互图编辑器

本教程在一个空场景中创建两张卡片，再加入选择、拖拽、端口连线与撤销。先完成[快速开始](./getting-started)，理解 `App`、`Node` 和 `shape.from()`。以下代码按章节顺序放在同一个 TypeScript 模块中，页面使用同样的 `<div id="stage"></div>` 容器。

## 安装插件

```bash
npm install @weiliang0121/rendx-engine @weiliang0121/rendx-graph-plugin \
  @weiliang0121/rendx-selection-plugin @weiliang0121/rendx-drag-plugin \
  @weiliang0121/rendx-connect-plugin @weiliang0121/rendx-history-plugin
```

## 定义卡片和端口

```ts
import { App, Node } from '@weiliang0121/rendx-engine';
import type { Graphics } from '@weiliang0121/rendx-engine';
import { createEdge, createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';
import type { NodeBase } from '@weiliang0121/rendx-graph-plugin';

const app = new App({ width: 640, height: 320 });
app.mount(document.getElementById('stage')!);
const graph = graphPlugin();
app.use(graph);

interface CardData extends NodeBase {
  title: string;
}

graph.register(
  'card',
  createNode<CardData>({
    render(ctx, data) {
      const background = Node.create('round', { fill: '#1e293b' });
      background.shape.from(0, 0, ctx.width, ctx.height);
      background.shape.options(8);
      ctx.group.add(background);

      const title = Node.create('text', {
        fill: '#f8fafc',
        fontSize: 14,
        textAnchor: 'middle',
        dominantBaseline: 'middle',
      });
      title.shape.from(data.title, ctx.width / 2, ctx.height / 2);
      ctx.group.add(title);

      const port = Node.create('circle', { fill: '#60a5fa' });
      port.shape.from(ctx.width, ctx.height / 2, 5);
      port.data = { role: 'port' };
      ctx.group.add(port);
    },
    traits: { connectable: (group) => group.children.filter((child) => child.data?.role === 'port') },
  }),
);

graph.add('card', { id: 'a', x: 48, y: 112, width: 144, height: 64, title: '开始' });
graph.add('card', { id: 'b', x: 320, y: 112, width: 144, height: 64, title: '结束' });
app.render();
```

默认保留浏览器的触屏滚动。若编辑区需要接管任意方向的单指拖动，可给上述 `App` 配置添加 `touchAction: 'none'`。这会限制从编辑区开始的页面滚动和缩放，详见[触屏输入](/api/events#触屏输入)。

每张卡片是一个有稳定 `id` 的图元素，元素分组的位置来自数据里的 `x` 和 `y`。分组内部的卡片背景、文字和端口使用局部坐标。端口解析器通过 `data.role` 找到参与连线的子节点。

## 选择并拖拽卡片

```ts
import { selectionPlugin } from '@weiliang0121/rendx-selection-plugin';
import { dragPlugin } from '@weiliang0121/rendx-drag-plugin';

function toElement(target: Graphics): Graphics | null {
  if (target.data.role === 'port') return null;
  for (let current: Graphics | null = target; current; current = current.parent) {
    if (current.name && graph.get(current.name)?.group === current) return current;
  }
  return null;
}

app.use(selectionPlugin({ enableHover: true, enableMarquee: true, hitDelegate: toElement }));
app.use(dragPlugin({ hitDelegate: toElement }));
```

端口留给连线手势。命中检测先找到叶子节点，`hitDelegate` 将它映射到图元素分组。拖拽插件能通过图插件把位移写回元素数据。此时点击卡片可选中，拖动卡片可改变位置。

## 连线并更新边

```ts
import { connectPlugin } from '@weiliang0121/rendx-connect-plugin';

graph.register(
  'edge',
  createEdge((ctx) => {
    const from = ctx.source?.data;
    const to = ctx.target?.data;
    if (!from || !to) return;

    const line = Node.create('line', { stroke: '#3b82f6', strokeWidth: 2 });
    line.shape.from(from.x + (from.width ?? 0), from.y + (from.height ?? 0) / 2, to.x + (to.width ?? 0), to.y + (to.height ?? 0) / 2);
    ctx.group.add(line);
  }),
);

app.use(connectPlugin({ edgeType: 'edge' }));
```

从一个蓝色端口拖向另一个端口。连接成功后，连线插件按 `edgeType` 添加图元素。图插件默认把边的两端登记为依赖，移动任一端都会重新计算该边。拖拽、连线和框选通过同一个[指针通道](/api/interaction)协调。

## 撤销与重做

```ts
import { historyPlugin, type HistoryStep } from '@weiliang0121/rendx-history-plugin';

const history = historyPlugin({ maxSteps: 50 });
app.use(history);

let dragStep: HistoryStep | undefined;
app.bus.on('drag:start', () => {
  dragStep = history.begin();
});
app.bus.on('drag:end', () => dragStep?.commit());
app.bus.on('drag:cancel', () => dragStep?.cancel());

let connectStep: HistoryStep | undefined;
app.bus.on('connect:start', () => {
  connectStep = history.begin();
});
app.bus.on('connect:complete', () => connectStep?.commit());
app.bus.on('connect:cancel', () => connectStep?.cancel());
```

手势开始时暂存操作前的快照，完成后才入栈。可以先拖动卡片并撤销，再开始连线并按 Escape 取消，这时仍能重做刚才的移动。删除等确定执行的修改可在操作前直接调用 `history.push()`，详见 [History 指南](./plugins/history)。

将 `history.undo()` 和 `history.redo()` 绑定到宿主的按钮，再用 `canUndo` 和 `canRedo` 控制按钮状态。恢复前需要注册元素类型，因为图插件会按类型定义重建节点和边。若只需要记录卡片的坐标变化，也可以把三个拖拽监听器换成[位移记录](./plugins/history#只记录移动的节点)。

## 继续阅读

- [插件总览](./plugins/)说明各插件的职责、安装顺序和状态。
- [图编辑器示例](/graph-editor)展示工具栏、网格、缩放、小地图和更多业务操作。
