# Grid：点阵背景

Grid 在渲染层下方绘制独立的背景 Canvas。点阵的间距和半径使用画布像素。缩放和平移场景时，点阵保持固定。Grid 只绘制背景，拖拽吸附需另设 [Drag 的 `constraint.grid`](./drag#安装与约束)。

## 安装与更新

在已挂载的 `app` 中安装插件。

```ts
import { gridPlugin } from '@weiliang0121/rendx-grid-plugin';

const grid = gridPlugin({ spacing: 20, dotRadius: 1, color: '#d0d0d0' });
app.use(grid);

grid.update({ spacing: 40, color: '#dddddd' });
```

App 尺寸改变时，插件重新调整位图尺寸并绘制。Grid 的选项、默认值与方法见[包参考](/packages/grid-plugin)。
