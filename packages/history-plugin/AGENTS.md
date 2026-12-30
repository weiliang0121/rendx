# rendx-history-plugin 维护指南

通过 App 场景快照或可逆操作实现撤销和重做。

## 源码地图

| 入口                             | 职责                                                |
| -------------------------------- | --------------------------------------------------- |
| [`history.ts`](./src/history.ts) | 快照和操作共用的历史栈、undo/redo、状态查询和重置。 |

## 修改约束

- push() 保存调用时的场景并清空重做栈。宿主管理操作边界。
- begin() 暂存一份操作前快照，只有当前步骤能提交或取消。取消不改变历史栈，手势中撤销或重做时用暂存快照替代中间位置。
- 快照通过 `app.restoreFromJSON()` 恢复。清场和恢复前都丢弃暂存，保留已提交的历史。切换文档时由宿主调用 `reset()`。
- record() 只登记已完成操作。回调按稳定标识查找当前元素，执行前检查所有目标。遇到暂存手势先恢复起点，其他情况下操作的记录与回放都不复制场景。
- 撤销和重做成功后移栈并同步绘制。回调返回 false 或抛错时保留记录。回放期间忽略嵌套记录和撤销重做。

## 验证

从仓库根目录运行 `pnpm test packages/history-plugin/tests`。

| 测试                                                                                   | 覆盖内容                                             |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [`history-plugin.test.ts`](./tests/history-plugin.test.ts)                             | 撤销、重做、栈管理与重置。                           |
| [`operations.test.ts`](./tests/operations.test.ts)                                     | 图元素位移、依赖边、快照混用、手势取消、失败与重入。 |
| [`packages/engine/tests/history.test.ts`](../../packages/engine/tests/history.test.ts) | App 场景快照与图层恢复。                             |

## 公开文档

[安装与示例](./README.md) · [公开参考](../../docs/packages/history-plugin.md) · [版本记录](./CHANGELOG.md)
