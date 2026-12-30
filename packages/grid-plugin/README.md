# @weiliang0121/rendx-grid-plugin

在 Rendx 场景下绘制独立的点阵背景。

## 安装

```bash
npm install @weiliang0121/rendx-grid-plugin @weiliang0121/rendx-engine
```

## 用法

在浏览器页面中添加 `<div id="container"></div>`。

```ts
import { App } from '@weiliang0121/rendx-engine';
import { gridPlugin } from '@weiliang0121/rendx-grid-plugin';

const app = new App({ width: 800, height: 600 });
app.mount(document.getElementById('container')!);

app.use(gridPlugin());
```

点阵由独立的背景层绘制。它提供视觉参照，需要让节点吸附到格点时，在拖拽插件中配置约束。

## 参考

`gridPlugin`

- [使用文档](https://weiliang0121.github.io/rendx/packages/grid-plugin.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/grid-plugin/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/grid-plugin/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/grid-plugin/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
