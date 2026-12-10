---
next:
  text: 场景图、坐标与帧
  link: /guide/concepts
---

# 快速开始

这篇指南用一个圆形节点介绍 Rendx 的三个基本动作：挂载画布、创建节点、同步绘制。示例适用于有模块构建工具的浏览器项目。

## 安装与挂载

```bash
npm install @weiliang0121/rendx-engine
```

在页面中添加一个容器。

```html
<div id="stage"></div>
```

在浏览器入口中创建 `App`。尺寸使用 CSS 像素。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 480, height: 280 });
app.mount(document.getElementById('stage')!);
```

默认后端为 Canvas 2D。使用 SVG 时，在构造选项中加上 `renderer: 'svg'`。

## 创建与绘制

把以下代码接在同一个模块中。

```ts
const circle = Node.create('circle', { fill: '#2563eb' });
circle.shape.from(240, 140, 48);
app.scene.add(circle);
app.render();
```

`Node.create()` 选择形状和初始样式，`shape.from()` 设置几何。圆形的三个参数依次为圆心 x、圆心 y、半径。节点通过 `scene.add()` 追加到默认层，`render()` 同步绘制需要更新的层。

## 响应点击

```ts
circle.on('click', () => {
  circle.shape.from(240, 140, 64);
  circle.attrs.set('fill', '#db2777');
  app.render();
});
```

点击圆形后，`shape.from()` 更新半径并标记几何需要重算，`attrs.set()` 更新填充色。组件卸载或页面移除画布时，调用 `app.dispose()` 释放资源。

## 下一步

- [场景图、坐标与帧](./concepts)说明节点如何分组、绘制和响应事件。
- [交互图编辑器教程](./interactive-editor)使用插件构建可拖拽、连线和撤销的画布。
- [图表快速开始](/chart/getting-started)从数据绘制带坐标轴的柱状图。
