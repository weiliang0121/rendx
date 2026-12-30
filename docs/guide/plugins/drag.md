# Drag：移动与约束

Drag 在指针移动达到阈值后开启拖拽，按约束计算节点位置。指针释放完成拖拽，Escape 或 `cancel()` 恢复起始位置。

## 安装与约束

在已有节点的 `app` 中安装插件。以下配置将位移约束在 x 轴，再按网格吸附并限制 x 范围。

```ts
import { dragPlugin } from '@weiliang0121/rendx-drag-plugin';

app.use(
  dragPlugin({
    threshold: 3,
    constraint: { axis: 'x', grid: [20, 0], bounds: { minX: 0, maxX: 800 } },
  }),
);
```

## 选择拖拽目标

阈值按场景坐标计算，任一轴达到 `threshold` 即启动拖拽。缩放后，相同场景距离对应的屏幕像素数会变化。普通场景默认使用命中的节点。对于由多个叶子组成的元素，用 `hitDelegate` 返回整个分组，再使用 `filter` 或 `draggable` trait 限定目标。搭配 Selection 时，拖动选中集合中的节点会一起移动通过 `filter` 且未声明 `draggable: false` 的选中目标。

## 写入位置

通过 `applyPosition` 可提供自定义写入。默认情况下，属于 Graph 的目标更新元素数据，因此依赖边一起重绘，普通 Graphics 则调用 `translate()`。只改变位置时，可在 `drag:end` 后按 ID 和起止坐标[记录位移](./history#只记录移动的节点)。若一次拖拽还会修改其他业务数据，也可以在 `drag:start` 暂存快照，在 `drag:end` 提交，在 `drag:cancel` 丢弃暂存。

[Drag 包参考](/packages/drag-plugin)列出具体选项、位置工具和事件负载。[编辑器教程](/guide/interactive-editor#选择并拖拽卡片)提供 Graph 委托示例。
