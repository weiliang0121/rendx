# rendx-minimap-plugin

小地图在画布角落绘制可见节点的简化矩形及视口框。容器设置了 `pointer-events: none`，不接管指针导航。

安装示例和使用顺序见[插件指南](/guide/plugins/minimap)。

## 选项

```typescript
interface MinimapPluginOptions {
  /** 小地图宽度（px，默认 150） */
  width?: number;
  /** 小地图高度（px，默认 110） */
  height?: number;
  /** 位置（默认 'bottom-right'） */
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  /** 距容器边缘间距（px，默认 10） */
  margin?: number;
  /** 背景色（默认 'rgba(255,255,255,0.9)'） */
  background?: string;
  /** 边框色（默认 '#ccc'） */
  borderColor?: string;
  /** 视口指示器边框色（默认 'rgba(24,144,255,0.8)'） */
  viewportColor?: string;
  /** 节点默认填充色（默认 '#999'） */
  nodeFill?: string;
}
```

## API

| 方法              | 说明                             |
| ----------------- | -------------------------------- |
| `draw()`          | 重绘小地图                       |
| `resize()`        | 重绘（内部调用 `draw()`）        |
| `update(options)` | 更新配置并重绘                   |
| `clear()`         | 重绘一次（`app.clear()` 后调用） |
| `dispose()`       | 移除 DOM 元素                    |

小地图遍历非事件层中可见且包围盒非空的节点，包括视口外的节点。按节点与画布的并集等比缩放，隐藏的预览线和选框不会扩大范围。填充色优先取节点的 `fill`，否则使用 `nodeFill`。挂载容器后安装插件。
