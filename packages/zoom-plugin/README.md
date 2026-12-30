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

滚轮缩放以指针位置为中心。平移与拖拽、框选共用指针锁，平移优先级最低。

## 参考

`zoomPlugin`

- [使用文档](https://weiliang0121.github.io/rendx/guide/plugins/zoom.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/zoom-plugin/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/zoom-plugin/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/zoom-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
