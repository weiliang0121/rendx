# rendx-drag-plugin

为节点提供拖拽、位置约束和多选联动。安装与用法见[拖拽指南](/guide/plugins/drag)。

## DragPluginOptions

```typescript
interface DragPluginOptions {
  /** 命中委托 — 将叶子命中映射为逻辑拖拽目标 */
  hitDelegate?: (target: Graphics) => Graphics | null;
  /** 过滤器 — 控制哪些节点可被拖拽 */
  filter?: (target: Graphics) => boolean;
  /** 多选联动（默认 true，需配合 selection-plugin） */
  enableGroupDrag?: boolean;
  /** 拖拽约束 */
  constraint?: DragConstraint;
  /** 触发阈值，按场景坐标计算（默认 3） */
  threshold?: number;
  /** 拖拽中光标样式（默认 'grabbing'） */
  cursor?: string;
  /** 自定义位置写入逻辑 */
  applyPosition?: (target: Graphics, newX: number, newY: number, delta: Point) => void;
}
```

### DragConstraint

```typescript
interface DragConstraint {
  /** 轴锁定：仅允许沿某轴拖拽 */
  axis?: 'x' | 'y' | 'both';
  /** 网格吸附：数字或 [gridX, gridY] */
  grid?: number | [number, number];
  /** 边界限制 */
  bounds?: { minX?: number; minY?: number; maxX?: number; maxY?: number };
}
```

## DragPlugin

| 方法           | 说明                     |
| -------------- | ------------------------ |
| `isDragging()` | 当前是否正在拖拽         |
| `getTargets()` | 获取当前拖拽目标（只读） |
| `cancel()`     | 编程式取消拖拽并回滚     |

## 事件与状态

| 事件          | 负载                                                  |
| ------------- | ----------------------------------------------------- |
| `drag:start`  | `{targets, origin}`                                   |
| `drag:move`   | `{targets, delta, totalDelta}`                        |
| `drag:end`    | `{targets, totalDelta, startPositions, endPositions}` |
| `drag:cancel` | `{targets}`                                           |

`origin`、`delta` 和 `totalDelta` 是约束前的场景坐标或位移。位置快照 `{target, x, y}` 记录 Graph 节点数据或普通目标的平移量。判断约束后的实际位移时，比较起止快照。

通过 `drag:dragging` 与 `drag:targets` 查询 App 状态。拖拽占用 `pointer-exclusive`，默认优先级是 10。

按 Escape、收到当前指针的 `pointercancel` 或 `lostpointercapture`、窗口失焦或通道被抢占时，插件会取消拖拽并回滚仍在场景中的原目标。发出 `drag:end` 或 `drag:cancel` 前已释放锁并重置状态。清场或恢复快照时则直接丢弃本次手势，防止旧位置覆盖同 ID 的新节点。

## 工具函数

```typescript
import { constrainDelta, snapToGrid, clampToBounds, applyConstraint } from '@weiliang0121/rendx-drag-plugin';

// 轴约束
constrainDelta(10, 5, { axis: 'x' }); // → [10, 0]

// 网格吸附
snapToGrid(17, 23, { grid: 10 }); // → [20, 20]

// 边界限制
clampToBounds(850, -10, { bounds: { minX: 0, minY: 0, maxX: 800, maxY: 600 } });
// → [800, 0]

// 综合约束（axis → grid → bounds 顺序应用）
applyConstraint(100, 100, 55, 33, { axis: 'both', grid: 10, bounds: { minX: 0, maxX: 800 } });
// → [160, 130]
```
