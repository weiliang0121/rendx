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

## 参考

常用入口为 `App`、`Node`、`Group`、`Layer`、`Scene`。

- [使用文档](https://weiliang0121.github.io/rendx/guide/getting-started.html)
- [源码与维护指南](https://github.com/weiliang0121/rendx/tree/main/packages/engine)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/engine/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
