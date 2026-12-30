# @weiliang0121/rendx-graph-plugin

注册节点与边的类型，管理图元素、依赖更新与序列化。

## 安装

```bash
npm install @weiliang0121/rendx-graph-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';
import { createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';
import type { NodeBase } from '@weiliang0121/rendx-graph-plugin';

const app = new App({ width: 800, height: 600 });
app.mount(document.getElementById('container')!);

interface CardData extends NodeBase {
  title: string;
}

const card = createNode<CardData>((ctx, data) => {
  const text = Node.create('text', { fill: '#172554', fontSize: 16 });
  text.shape.from(data.title, 0, 16);
  ctx.group.add(text);
});

const graph = graphPlugin();
app.use(graph);
graph.register('card', card);
graph.add('card', { id: 'c1', x: 24, y: 32, title: 'A' });
app.render();
```

为图元素分配稳定的 `id`。恢复快照前先注册用到的节点和边类型，恢复后按 ID 重新查询图元素。

## 参考

`graphPlugin`、`createNode`、`createEdge`

- [使用文档](https://weiliang0121.github.io/rendx/packages/graph-plugin.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/graph-plugin/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/graph-plugin/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/graph-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
