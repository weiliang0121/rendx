# @weiliang0121/rendx-drag-plugin

为 Rendx 节点添加拖拽，并支持位置约束与多选联动。

## 安装

```bash
npm install @weiliang0121/rendx-drag-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';
import { dragPlugin } from '@weiliang0121/rendx-drag-plugin';

const app = new App({ width: 800, height: 600 });
app.mount(document.getElementById('container')!);

const node = Node.create('rect', { fill: '#2563eb' });
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();

app.use(dragPlugin({ constraint: { axis: 'x' }, threshold: 3 }));
```

## 参考

常用入口为 `dragPlugin`、`applyConstraint`、`snapToGrid`。

- [使用文档](https://weiliang0121.github.io/rendx/guide/plugins/drag.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/drag-plugin)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/drag-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
