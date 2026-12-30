# Selection：选中与框选

Selection 将点击、Shift 多选、框选和悬停转换为选择状态与覆盖层。精确选项见[包参考](/packages/selection-plugin)。

## 命中目标与覆盖层

`hitDelegate` 将叶子节点映射到逻辑目标，返回 `null` 时跳过该命中。例如在图编辑器中从标题或矩形向上找到元素分组。完整写法见[编辑器教程](/guide/interactive-editor#选择并拖拽卡片)。

开启 `enableMarquee` 后，从未命中可选目标的位置按下，任一轴移动超过 3 个画布像素即开始框选。松手时按默认层中可见、可响应指针的叶子包围盒与选区相交的结果选中目标，并按委托后的目标去重。触摸移动不会触发悬停高亮。

默认选择框根据目标的世界包围盒绘制在 `selection` 层。对于边等非矩形目标，可通过 `renderOverlay(target, type)` 返回自定义节点，返回 `null` 时绘制默认矩形。选框使用画布坐标，并随视图变化重新计算。自定义覆盖层的生命周期见[覆盖层节点的复用](/guide/overlay-nodes)。

## 基本使用

```typescript
import { selectionPlugin } from '@weiliang0121/rendx-selection-plugin';

const sel = selectionPlugin({
  enableHover: true,
  enableMarquee: true,
  enableMultiSelect: true,
  selectionStyle: { stroke: '#1890ff', padding: 2 },
  hoverStyle: { stroke: '#91d5ff' },
  marqueeStyle: { fill: 'rgba(24,144,255,0.08)' },
});
app.use(sel);
```

## 编程式 API

```typescript
sel.select([node1, node2]); // 设置选中列表
sel.getSelected(); // 读取选中列表（按只读使用）
sel.clearSelection(); // 清空选中
sel.getHovering(); // 获取悬停节点
```

## 事件与状态

| 事件名                   | 负载                     | 触发时机     |
| ------------------------ | ------------------------ | ------------ |
| `selection:change`       | selected、added、removed | 选中集合变更 |
| `selection:hover-change` | `{ current, previous }`  | 悬停目标变更 |

`selection:change` 提供当前选中集合、本次新增和本次移除。

| State Key            | 类型               | 说明     |
| -------------------- | ------------------ | -------- |
| `selection:selected` | `Graphics[]`       | 选中列表 |
| `selection:hovering` | `Graphics \| null` | 悬停节点 |
