# rendx-grid-plugin

点阵网格背景插件，在画布下方叠加独立 Canvas 绘制等间距圆点网格，常用于编辑器对齐参考。

安装示例和使用顺序见[插件指南](/guide/plugins/grid)。

## 选项

```typescript
interface GridPluginOptions {
  /** 点阵间距（px，默认 20） */
  spacing?: number;
  /** 点半径（px，默认 1） */
  dotRadius?: number;
  /** 点颜色（默认 '#d0d0d0'） */
  color?: string;
  /** 层级（默认 -1，在所有渲染层下方） */
  zIndex?: number;
}
```

## API

| 方法              | 说明                   |
| ----------------- | ---------------------- |
| `draw()`          | 清空并重绘网格         |
| `resize(w, h)`    | 调整 Canvas 尺寸并重绘 |
| `update(options)` | 更新配置并重绘         |
| `dispose()`       | 移除 Canvas 元素       |

背景画布独立于场景矩阵，支持 DPR，并通过 `pointer-events: none` 让交互穿过背景。挂载容器后安装插件。
