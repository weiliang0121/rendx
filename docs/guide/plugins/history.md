# History：撤销与重做

History 把场景快照和可逆操作放在同一条时间线上。宿主决定每次编辑记录什么。创建、删除和连线可以保存快照。大图里只移动几个节点时，记录这些节点的起点和终点就能省去整张图的复制和重建。

`undo()` 和 `redo()` 成功时同步绘制并返回 `true`。工具栏按钮可读取 `canUndo` 和 `canRedo`。

## 记录可取消的手势

在手势开始时调用 `begin()` 暂存操作前的场景。成功时调用返回对象的 `commit()`，此时才会新增撤销记录并清空重做栈。取消时调用 `cancel()` 丢弃暂存，原有的撤销和重做记录都保留。

```ts
import { historyPlugin, type HistoryStep } from '@weiliang0121/rendx-history-plugin';

const history = historyPlugin({ maxSteps: 50 });
app.use(history);

let dragStep: HistoryStep | undefined;
app.bus.on('drag:start', () => {
  dragStep = history.begin();
});
app.bus.on('drag:end', () => dragStep?.commit());
app.bus.on('drag:cancel', () => dragStep?.cancel());

let connectStep: HistoryStep | undefined;
app.bus.on('connect:start', () => {
  connectStep = history.begin();
});
app.bus.on('connect:complete', () => connectStep?.commit());
app.bus.on('connect:cancel', () => connectStep?.cancel());
```

`cancel()` 只丢弃历史快照。Drag 会把节点移回起点，Connect 会隐藏预览线。自定义操作如果已改动场景，宿主需要自行回滚。

## 只记录移动的节点

如果拖拽目标是 Graph 的节点分组，且拖拽只改变位置，可以用下面的监听器**替换上面的三个拖拽监听器**。连线仍用快照。Drag 已在 `drag:end` 之前完成了移动，`record()` 只登记回调。取消拖拽不会收到 `drag:end`，拖回原位也跳过记录。

```ts
import type { DragEndEvent } from '@weiliang0121/rendx-drag-plugin';
import type { App } from '@weiliang0121/rendx-engine';
import type { GraphPlugin, NodeBase } from '@weiliang0121/rendx-graph-plugin';
import type { SelectionPlugin } from '@weiliang0121/rendx-selection-plugin';

interface Move {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

function applyMoves(app: App, moves: Move[], key: 'from' | 'to') {
  const graph = app.getPlugin('graph') as GraphPlugin | undefined;
  if (!graph || moves.some(({ id }) => graph.get(id)?.role !== 'node')) return false;

  for (const move of moves) graph.get<NodeBase>(move.id)!.update(move[key]);
  const selection = app.getPlugin('selection') as SelectionPlugin | undefined;
  selection?.refreshOverlay();
}

app.bus.on('drag:end', ({ startPositions, endPositions }: DragEndEvent) => {
  const moves: Move[] = [];
  endPositions.forEach(({ target, x, y }, i) => {
    const start = startPositions[i];
    if (start.x === x && start.y === y) return;
    moves.push({ id: target.name, from: { x: start.x, y: start.y }, to: { x, y } });
  });
  if (!moves.length) return;

  history.record({
    undo: (app) => applyMoves(app, moves, 'from'),
    redo: (app) => applyMoves(app, moves, 'to'),
  });
});
```

快照恢复会重建元素。因此，记录里只保留稳定的 ID 和坐标值，每次回放都重新查找元素。先确认所有节点都存在，再调用 `update()`，依赖边会随之更新。回放时，`refreshOverlay()` 让选框跟随节点移动。手势中要执行快捷键时，先调用 `drag.cancel()` 和 `connect.cancel()`。若目标缺失，返回 `false` 会保留这一步，修复后可以重试。回调执行过程中已发生的改动由宿主负责回滚。

## 记录确定执行的修改

删除或清空等操作通过校验后，在修改场景**之前**调用 `push()`。它立即保存当前场景并清空重做栈。按快捷键执行修改时也要先结束手势，避免把临时位置存入历史。

```ts
history.push();
app.clear();
history.undo(); // 恢复清空之前的场景
```

## 历史范围

场景数据按[序列化契约](/api/serialization)保存。图元素恢复依赖已注册的类型定义。快照和操作共用 `maxSteps` 限额，超过上限后丢弃最早的记录。

[图编辑器示例](/graph-editor)演示两种记录方式如何配合。[History 包参考](/packages/history-plugin)列出暂存的有效期、失败处理和重置方法。
