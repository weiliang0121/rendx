---
next:
  text: 核心概念：一次操作的路径
  link: /guide/concepts
---

# 教程：从一次拖拽开始

这一页要做一块能选中、拖动、连线、撤销的画布。它不追求功能完整，只要求你能指出每一步由谁完成：谁收到了指针、谁改动了坐标、谁决定重画、谁保存了可以撤销的状态。

代码按顺序追加在同一个文件里即可。需要完整实现时，可以对照 [图编辑器](/graph-editor) 的源码。

## 准备

`rendx-engine` 面向浏览器环境。命中检测分两路：`path` / `line` 用 `Path2D` 精确判定（需要 `OffscreenCanvas`，环境里没有就恒不命中），其余形状用几何解析或包围盒。它同时提供 ESM 与 CJS 产物。

```bash
pnpm add @weiliang0121/rendx-engine
```

所有包都在 `@weiliang0121` scope 下（`@weiliang0121/rendx-<name>`），文档正文里简称 `rendx-<name>`；import 与安装命令要写全名。

如果要从仓库源码构建，Node 需要 22.18 以上、pnpm 10 以上，具体命令见[本地开发](./development)。

## 第一帧

```ts
import {App, Node} from '@weiliang0121/rendx-engine';

const app = new App({width: 960, height: 600});
app.mount(document.getElementById('stage')!);

const card = Node.create('round', {fill: '#1f2430', stroke: '#3a4152', strokeWidth: 1});
card.shape.from(80, 120, 180, 84);
card.shape.options(10);
app.scene.add(card);

const title = Node.create('text', {fill: '#e6e6e6', fontSize: 14, textAnchor: 'middle', dominantBaseline: 'middle'});
title.shape.from('第一张卡片', 170, 162);
app.scene.add(title);

app.render();
```

`app.mount()` 会在容器里建一个 `position: relative` 的包装层，再按 `layerIndex` 依次插入各层的画布；`app.scene.add()` 把节点放进 `default` 层。`render()` 是同步渲染一帧，只画脏了的层——连续调用第二次通常什么也不做，因为上一层绘制结束时已经清掉了脏标记。

形状参数在 `shape.from()` 里，视觉属性在 `Node.create()` 的第二个参数里。文本对齐不是 `from()` 的参数：它读属性里的 `textAnchor`（`start` / `middle` / `end`）与 `dominantBaseline`。属性为 `none` 或缺失时不会绘制，文本必须显式给 `fill`。

## 让动画自己推进

```ts
// useTransform() 只是初始化，返回的是 card 本身；链式配置在 card.transform 上
card.useTransform();
card.transform.translate(300, 0).duration(1200).easing('inOutCubic').repeat(true);
app.requestRender();
```

`requestRender()` 请求下一帧，并且是幂等的：一帧只执行一次。渲染循环在 `scene.tick()` 之后判断还有没有脏层，没有就停掉，等下一次请求再唤醒。所以静态内容不需要常驻的 `requestAnimationFrame`。

## 装上图插件

图插件管的不是绘制，而是元素的类型、位置和依赖关系。

```ts
import {graphPlugin, createNode} from '@weiliang0121/rendx-graph-plugin';

// 装 graph 之前：第一帧那两张卡片是直接加进 default 层的，留在场上会和图里的节点重复一份。
// 顺序很重要——graph 的两个分组也住在 default 层，等它装好之后再 clear() 会把分组一起清掉。
app.getLayer('default')!.clear();

const graph = graphPlugin();
app.use(graph);

graph.register(
  'card',
  createNode<{id: string; x: number; y: number; width: number; height: number; title: string}>((ctx, data) => {
    const bg = Node.create('round', {fill: '#1f2430', stroke: '#3a4152', strokeWidth: 1});
    bg.shape.from(0, 0, ctx.width, ctx.height);
    bg.shape.options(10);
    ctx.group.add(bg);

    const label = Node.create('text', {fill: '#e6e6e6', fontSize: 14, textAnchor: 'middle', dominantBaseline: 'middle'});
    label.shape.from(data.title, ctx.width / 2, ctx.height / 2);
    ctx.group.add(label);
  }),
);

graph.add('card', {id: 'a', x: 80, y: 120, width: 180, height: 84, title: '开始'});
graph.add('card', {id: 'b', x: 420, y: 120, width: 180, height: 84, title: '结束'});
```

图插件会自己在 `default` 层建 `__graph_nodes__` / `__graph_edges__` 两个分组。它们也是层里的节点，所以「清掉示例内容」必须发生在 `app.use(graph)` 之前：装好之后再调 `clear()`，两个分组会一起被摘下来，之后 `graph.add()` 就变成往不在画上的分组里塞节点——不报错，也永远画不出来。（`app.clear()` 没这个问题：它会先清层、再让每个插件重建自己那份东西。）

`graph.add()` 会为元素建一个 `Group`，把 `x` / `y` 写成它的 `translate`，再挂进隐藏的 `__graph_nodes__` 分组；边的分组是 `__graph_edges__`，永远在节点下方。渲染函数拿到的是 `ctx.group` 与元素数据，不需要关心自己挂在哪一层。

`add()` 有两种会直接抛错的情况：类型没有注册、`id` 重复。元素数据缺少 `id` 不会被拦下：它会以 `undefined` 当 id 存进元素表，所以这个字段别省。边会自动把 `source` / `target` 记成依赖；节点更新时，依赖它的边会被要求重建。

## 选中与拖拽

```ts
import {selectionPlugin} from '@weiliang0121/rendx-selection-plugin';
import {dragPlugin} from '@weiliang0121/rendx-drag-plugin';
import type {Graphics} from '@weiliang0121/rendx-engine';

const toElement = (target: Graphics) => {
  let current: Graphics | null = target;
  while (current && current.type !== 4) {
    if (current.name && graph.has(current.name)) return current;
    current = current.parent;
  }
  return null;
};

app.use(
  selectionPlugin({
    enableHover: true,
    enableMarquee: true,
    hitDelegate: toElement,
  }),
);
app.use(dragPlugin({hitDelegate: toElement}));
```

这里必须给 `hitDelegate`。指针命中的是元素分组里的某个叶子节点（背景矩形或文字），而拖拽和选中都应该以整个元素为单位。两个插件都会先查 `interaction.queryTraits(target)`，图插件安装时注册了特征提供者：节点默认可拖、可选、可连，边默认不可拖、位置由两端派生。

选择插件会申请一张 `selection` 层（`zIndex` 10），选框和悬停框都画在那里；拖拽插件不建层，只在移动时改位置。两者共用 `pointer-exclusive` 通道，拖拽开始时拿到锁，框选就不会同时启动。

## 连线

端口只是元素里的一个圆点，用 `data` 标注它是端口、在哪一侧；再用 `traits.connectable` 把它解析出来。

```ts
import {createEdge} from '@weiliang0121/rendx-graph-plugin';
import {connectPlugin} from '@weiliang0121/rendx-connect-plugin';

type CardData = {id: string; x: number; y: number; width: number; height: number; title: string};

const cardWithPorts = createNode<CardData>({
  render: (ctx, data) => {
    // ...背景与标题同上
    for (const side of ['left', 'right'] as const) {
      const port = Node.create('circle', {fill: '#0f1117', stroke: '#6b7280', strokeWidth: 1.5});
      port.shape.from(side === 'left' ? 0 : ctx.width, ctx.height / 2, 5);
      port.data = {role: 'port', side};
      ctx.group.add(port);
    }
  },
  traits: {
    connectable: group => group.children.filter(child => child.data?.role === 'port'),
  },
});

graph.register('card', cardWithPorts);
```

`register()` 是覆盖式的：同名类型再注册会替换定义，已经创建的元素不会自动重绘，需要 `graph.get('a')?.update({})` 触发一次重建。

边的渲染函数自己计算路径，`ctx.source` / `ctx.target` 是两端的元素实例。

```ts
graph.register(
  'edge',
  createEdge((ctx, data) => {
    const from = ctx.source?.data as CardData | undefined;
    const to = ctx.target?.data as CardData | undefined;
    if (!from || !to) return;

    const side = (data as {sourcePort?: {side?: string}}).sourcePort?.side ?? 'right';
    const sx = from.x + (side === 'left' ? 0 : from.width!);
    const sy = from.y + from.height! / 2;
    const tx = to.x;
    const ty = to.y + to.height! / 2;

    const path = Node.create('path', {stroke: '#6b7280', strokeWidth: 2, fill: 'none'});
    path.shape.from(`M ${sx} ${sy} C ${sx + 60} ${sy}, ${tx - 60} ${ty}, ${tx} ${ty}`);
    ctx.group.add(path);
  }),
);

app.use(connectPlugin({edgeType: 'edge'}));
```

连接完成时，若装了图插件且给了 `edgeType`，连线插件会调用 `graph.add(edgeType, data)`。默认 `data` 是 `{id: 'edge-xxxx', source, target}`，并把端口上的 `data` 原样带成 `sourcePort` / `targetPort`；要加自己的字段就用 `edgeFactory`。没装图插件或不给 `edgeType` 时，它改为直接创建一条 `line` 节点，并用 `syncConnections()` 跟随端点。

重复的边会被跳过：`source` 与 `target` 相同的一对元素已经存在时，不再创建。

## 撤销

```ts
import {historyPlugin} from '@weiliang0121/rendx-history-plugin';

const history = historyPlugin({maxSteps: 80});
app.use(history);

app.bus.on('drag:start', () => history.push());
app.bus.on('connect:start', () => history.push());
```

`push()` 保存的是调用这一刻的场景，所以要在改动之前调用；图编辑器正是在 `drag:start` 和 `connect:start` 里各推一次。`undo()` 会把当前场景压进重做栈，再用快照恢复；`redo()` 反过来。两个方法都有返回值，`canUndo` / `canRedo` 可以直接用工具栏状态。

恢复不是回退时间，而是按快照重建场景：所有层被清空重建，图插件删掉反序列化出的静态分组，再用注册表把元素重新 `add` 回来。因此 `register()` 必须早于任何一次 `restoreFromJSON()`，否则这些元素会被跳过并在控制台留下警告。

## 到这里为止

你现在有一块画布，节点能选中、能拖动、能从端口连线、能撤销。接下来取决于你要做的东西：

- 想看这些结构在一次操作里的顺序，读[核心概念](./concepts)。
- 想查签名与默认值，进 [API 参考](/api/engine)。
- 想看八个插件同时在场时怎么接线，读[图编辑器](/graph-editor)。
- 想先跑基准，看 10k 节点整帧与快照恢复的实测数字，读[性能基准](/benchmarks)。
