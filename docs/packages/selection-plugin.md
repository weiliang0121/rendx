# rendx-selection-plugin

选框交互插件 — 提供节点选中、悬停高亮、框选（marquee）和光标管理。

安装示例和使用顺序见[插件指南](/guide/plugins/selection)。

## 选项

```typescript
interface SelectionPluginOptions {
  /** 选中框样式 */
  selectionStyle?: SelectionBoxStyle;
  /** 悬停高亮样式 */
  hoverStyle?: HoverStyle;
  /** 框选矩形样式 */
  marqueeStyle?: MarqueeStyle;
  /** 启用悬停高亮（默认 false） */
  enableHover?: boolean;
  /** 启用多选（Shift/Meta + 点击，默认 true） */
  enableMultiSelect?: boolean;
  /** 启用框选（空白处拖拽选区，默认 false） */
  enableMarquee?: boolean;
  /** 选框层 z-index（默认 10） */
  zIndex?: number;
  /** 命中委托 — 将叶子命中映射为逻辑节点 */
  hitDelegate?: (target: Graphics) => Graphics | null;
  /** 过滤器 — 是否允许选中 */
  filter?: (target: Graphics) => boolean;
  /** 自定义 overlay 渲染器 */
  renderOverlay?: (target: Graphics, type: 'selection' | 'hover') => Node | null;
}
```

## API

| 方法               | 说明                                |
| ------------------ | ----------------------------------- |
| `getSelected()`    | 返回内部数组本体（勿改）            |
| `getHovering()`    | 获取当前悬停节点                    |
| `select(targets)`  | 编程式设置逻辑目标，只应用 `filter` |
| `clearSelection()` | 清空所有选中                        |
| `refreshOverlay()` | 按当前目标重新计算覆盖层            |

调用 `app.unuse(sel)` 会结束框选，移除选框组、悬停组和框选矩形。共享图层中的 Connect 预览线和用户节点会保留，可再次调用 `app.use(sel)`。

## 事件

```typescript
app.bus.on('selection:change', (e) => {
  console.log('选中:', e.selected, '新增:', e.added, '移除:', e.removed);
});

app.bus.on('selection:hover-change', (e) => {
  console.log('悬停:', e.current, '上一个:', e.previous);
});
```

## 插件状态

| Key                  | 类型               | 说明         |
| -------------------- | ------------------ | ------------ |
| `selection:selected` | `Graphics[]`       | 选中节点列表 |
| `selection:hovering` | `Graphics \| null` | 悬停节点     |

## 光标管理

| 场景           | 光标        |
| -------------- | ----------- |
| 悬停到可选节点 | `pointer`   |
| 离开可选节点   | 重置        |
| 框选拖拽中     | `crosshair` |
| 框选结束       | 重置        |

## 委托与自定义覆盖层

`hitDelegate(target)` 可返回逻辑目标或 `null`。例子见[图编辑器教程](/guide/interactive-editor#选择并拖拽卡片)。点击、框选和悬停会依次使用 `hitDelegate`、`filter` 和 `selectable` 特征。自定义覆盖层可接收该目标和 `'selection'` 或 `'hover'`，并返回一个节点。`null` 表示使用默认矩形。覆盖层节点的复用与释放见[覆盖层指南](/guide/overlay-nodes)。

## 样式配置

### SelectionBoxStyle / HoverStyle

| 属性              | 选中框默认值    | 悬停框默认值    |
| ----------------- | --------------- | --------------- |
| `stroke`          | `'#1890ff'`     | `'#1890ff'`     |
| `strokeWidth`     | `2`             | `1`             |
| `strokeDasharray` | `'6, 3'`        | `'4, 2'`        |
| `fill`            | `'transparent'` | `'transparent'` |
| `padding`         | `2`             | `2`             |

### MarqueeStyle

| 属性              | 默认值                    |
| ----------------- | ------------------------- |
| `fill`            | `'rgba(24,144,255,0.08)'` |
| `stroke`          | `'#1890ff'`               |
| `strokeWidth`     | `1`                       |
| `strokeDasharray` | `'4, 2'`                  |

## 工具函数

```typescript
import { getWorldBBox } from '@weiliang0121/rendx-selection-plugin';

getWorldBBox(node); // Node → worldBBox
getWorldBBox(group); // Group → 子节点并集 BBox
```
