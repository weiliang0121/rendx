# @weiliang0121/rendx-connect-plugin

为 Rendx 图元素添加连线，支持端口吸附、预览和图元素建边。

## 安装

```bash
npm install @weiliang0121/rendx-connect-plugin @weiliang0121/rendx-engine @weiliang0121/rendx-graph-plugin
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';
import { connectPlugin } from '@weiliang0121/rendx-connect-plugin';
import { createNode, graphPlugin } from '@weiliang0121/rendx-graph-plugin';

const app = new App({ width: 320, height: 180 });
app.mount(document.getElementById('container')!);

const graph = graphPlugin();
app.use(graph);
graph.register(
  'dot',
  createNode(({ group }) => {
    const dot = Node.create('circle', { fill: '#2563eb' });
    dot.shape.from(0, 0, 16);
    group.add(dot);
  }),
);
graph.add('dot', { id: 'a', x: 80, y: 90 });
graph.add('dot', { id: 'b', x: 240, y: 90 });

app.use(connectPlugin({ snapRadius: 24 }));
app.render();
```

## 参考

常用入口为 `connectPlugin`。

- [使用文档](https://weiliang0121.github.io/rendx/guide/plugins/connect.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/connect-plugin)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/connect-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
