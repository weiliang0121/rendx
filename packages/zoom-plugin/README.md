# @weiliang0121/rendx-zoom-plugin

通过滚轮和拖拽缩放、平移 Rendx 场景。

## 安装

```bash
npm install @weiliang0121/rendx-zoom-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';
import { zoomPlugin } from '@weiliang0121/rendx-zoom-plugin';

const app = new App({ width: 800, height: 600 });
app.mount(document.getElementById('container')!);

const node = Node.create('rect', { fill: '#2563eb' });
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();
app.use(zoomPlugin({ minZoom: 0.25, maxZoom: 4 }));
```

## 参考

常用入口为 `zoomPlugin`。

- [使用文档](https://weiliang0121.github.io/rendx/guide/plugins/zoom.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/zoom-plugin)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/zoom-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
