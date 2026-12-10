# Rendx

Rendx 是面向浏览器的 2D 场景图引擎。图形、动画与指针事件共享同一套节点和图层，绘制可选 Canvas 2D 或 SVG。可以组合选择、拖拽、连线和撤销等插件构建图编辑器，也可以用图表插件把数据映射为可交互的图形。

## 快速开始

```bash
npm install @weiliang0121/rendx-engine
```

在页面中添加 `<div id="stage"></div>`，然后在浏览器入口中运行：

```ts
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 480, height: 280 });
app.mount(document.getElementById('stage')!);

const circle = Node.create('circle', { fill: '#2563eb' });
circle.shape.from(240, 140, 48);
app.scene.add(circle);
app.render();
```

构造 `App` 时设置 `renderer: 'svg'` 可选择 SVG 后端。更新几何使用 `shape.from()`，更新样式使用 `attrs.set()`，再调用 `app.render()` 绘制脏层。

## 阅读路线

| 目标                 | 入口                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| 绘制与更新第一个场景 | [快速开始](./docs/guide/getting-started.md) → [场景图、坐标与帧](./docs/guide/concepts.md)     |
| 构建可交互的编辑器   | [插件指南](./docs/guide/plugins/index.md) → [图编辑器教程](./docs/guide/interactive-editor.md) |
| 绘制图表             | [图表快速开始](./docs/chart/getting-started.md) → [图表架构](./docs/chart/architecture.md)     |
| 绘制表格小图         | [Mini Chart](./docs/packages/mini-chart.md)                                                    |
| 绘制 Mermaid 配图    | [Mermaid 配图指南](./docs/guide/mermaid.md) · [包参考](./docs/packages/diagram.md)             |
| 查方法与默认值       | [参考索引](https://weiliang0121.github.io/rendx/reference.html)                                |
| 运行示例             | [Playground](https://weiliang0121.github.io/rendx/playground/)                                 |
| 修改仓库             | [本地开发](./docs/guide/development.md) · [维护约定](./AGENTS.md)                              |

发布包使用 `@weiliang0121/rendx-<name>` 命名。引擎入口为 `@weiliang0121/rendx-engine`，图表入口为 `@weiliang0121/rendx-chart-plugin`。各包提供 ESM、CJS 和类型声明。

## 本地开发

需要 Node.js ≥ 22.18。使用仓库 `packageManager` 固定的 pnpm 版本。

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm --filter rendx-docs dev
```

源码与测试目录、像素测试、构建和发布命令见[本地开发](./docs/guide/development.md)。

## 许可证

[MIT](./LICENSE)
