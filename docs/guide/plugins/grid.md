# Grid：点阵背景

Grid 在渲染层下方绘制独立的背景 Canvas。点阵的间距、半径和颜色以画布像素配置，场景缩放和平移时保持位置固定。

## 安装与更新

在已挂载的 `app` 中安装插件。

```ts
import { gridPlugin } from '@weiliang0121/rendx-grid-plugin';

const grid = gridPlugin({ spacing: 20, dotRadius: 1, color: '#d0d0d0' });
app.use(grid);

grid.update({ spacing: 40, color: '#dddddd' });
```

App 尺寸改变时，插件重新调整位图尺寸并绘制。Grid 的选项、默认值与方法见[包参考](/packages/grid-plugin)。
