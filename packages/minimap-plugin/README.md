# @weiliang0121/rendx-minimap-plugin

绘制场景缩略图与当前视口。

## 安装

```bash
npm install @weiliang0121/rendx-minimap-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';
import { minimapPlugin } from '@weiliang0121/rendx-minimap-plugin';

const app = new App({ width: 800, height: 600 });
app.mount(document.getElementById('container')!);

const node = Node.create('rect', { fill: '#2563eb' });
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();

app.use(minimapPlugin({ width: 160, height: 110 }));
```

先挂载主画布，再安装缩略图插件。缩略图展示场景概览，主画布负责绘制实际节点。

## 参考

`minimapPlugin`

- [使用文档](https://weiliang0121.github.io/rendx/packages/minimap-plugin.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/minimap-plugin/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/minimap-plugin/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/minimap-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
