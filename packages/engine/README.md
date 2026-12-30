# @weiliang0121/rendx-engine

组织 2D 场景图、Canvas 2D 与 SVG 渲染、指针事件、动画及插件。

## 安装

```bash
npm install @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 800, height: 600 });
app.mount(document.getElementById('container')!);

const rect = Node.create('rect', { fill: '#0066ff' });
rect.shape.from(100, 100, 200, 150);
app.scene.add(rect);

app.render();
```

构造时传入 `renderer: "svg"` 可切换到 SVG。修改几何或样式后调用 `app.render()`，页面卸载时调用 `app.dispose()`。多图场景可按需启用 `lazyLayers`。

## 参考

`App`、`Node`、`Group`、`Layer`、`Scene`、`TextShape`

- [使用文档](https://weiliang0121.github.io/rendx/guide/getting-started.html)
- [场景图、坐标与帧](https://weiliang0121.github.io/rendx/guide/concepts.html)
- [App 参考](https://weiliang0121.github.io/rendx/api/engine.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/engine/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/engine/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/engine/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
