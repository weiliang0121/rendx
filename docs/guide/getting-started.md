# 画一个可点击的圆

点击画布中央的蓝色圆，它会变成粉红色，半径从 48 像素增至 64 像素。

```bash
npm install @weiliang0121/rendx-engine
```

在页面中添加画布容器。

```html
<div id="stage"></div>
```

把下面的代码放进浏览器项目的 TypeScript 入口，在容器加载后运行。

```ts
import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 480, height: 280 });
app.mount(document.getElementById('stage')!);

const circle = Node.create('circle', { fill: '#2563eb' });
circle.shape.from(240, 140, 48);
app.scene.add(circle);
app.render();

circle.on('click', () => {
  circle.shape.from(240, 140, 64);
  circle.attrs.set('fill', '#db2777');
  app.render();
});
```

## 改变位置和颜色

`app.scene.add(circle)` 把圆加入默认层。点击时直接修改这个节点，再用 `app.render()` 同步重绘有变化的图层。

- `shape.from(x, y, r)` 设置圆心和半径。把点击回调里的 `240` 改成 `320`，圆就会向右移动 80 像素。
- 把填充色改为 `circle.attrs.set('fill', '#16a34a')`，点击后圆会变绿。

`App` 的宽高使用 CSS 像素，默认用 Canvas 2D 绘制。要切换到 SVG，在构造选项中加上 `renderer: 'svg'`。组件卸载时调用 `app.dispose()` 释放资源。

## 下一步

- [场景图、坐标与帧](./concepts)介绍如何给多个节点分组和变换坐标。
- [交互图编辑器](./interactive-editor)在同一个画布上加入拖拽、连线和撤销。
