# Minimap：场景缩略图

Minimap 用场景节点的世界包围盒绘制缩略图，并描出当前视口。

## 安装与刷新

在已挂载的 `app` 中安装插件。

```ts
import { minimapPlugin } from '@weiliang0121/rendx-minimap-plugin';

const minimap = minimapPlugin({ width: 200, height: 150, position: 'bottom-right', margin: 10 });
app.use(minimap);

minimap.draw();
```

`draw()` 读取当前世界矩阵。修改位置后先调用 `app.render()` 或 `app.advance(time)`，再调用 `minimap.draw()`。结合 Zoom 时，可以在 `onZoomChange` 中刷新。App 调整尺寸或清空时，插件也会重绘。

[Minimap 包参考](/packages/minimap-plugin)提供配置项与绘制边界。
