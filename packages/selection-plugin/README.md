# @weiliang0121/rendx-selection-plugin

为 Rendx 场景添加点选、多选、框选和悬停。

## 安装

```bash
npm install @weiliang0121/rendx-selection-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';
import { selectionPlugin } from '@weiliang0121/rendx-selection-plugin';

const app = new App({ width: 800, height: 600 });
app.mount(document.getElementById('container')!);

const node = Node.create('rect', { fill: '#2563eb' });
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();

app.use(selectionPlugin({ enableHover: true }));
```

## 参考

常用入口为 `selectionPlugin`、`getWorldBBox`。

- [使用文档](https://weiliang0121.github.io/rendx/guide/plugins/selection.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/selection-plugin)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/selection-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
