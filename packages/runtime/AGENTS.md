# Runtime 维护指南

## 职责和入口

[公开入口](./src/main.ts) 导出 `createFigureRuntime()`、`replayFigures()`、`mountView()` 和对应类型。[事件处理](./src/runtime.ts) 负责图号分配、焦点、版本比较和顺序回放。[快照复制](./src/state.ts) 隔离外部输入并冻结数据。[视图管理](./src/view.ts) 负责挂载、更新、SVG 导出和清理。公开用法见[图表状态与视图管理](../../docs/packages/runtime.md)。

本包同时服务浏览器和 Node.js。保持零运行时依赖。具体的图表声明、模型调用、DOM、文件读写和会话归档由宿主处理。

## 维护约束

- 图号与版本从 0 开始。只在追加成功时分配图号，只在更新成功时增加版本。`activate` 控制是否切换焦点，`requireActive` 控制是否允许更新非当前图。
- `preview` 和 `apply` 共用检查顺序。拒绝或宿主校验抛错时不得改变图数、版本或当前图。拒绝校验回调中的重入写入。
- 只复用已由本包递归冻结的子树。不要把外部传入的浅冻结对象当作可信快照。回放用同一套事件处理逻辑，首个错误须带事件索引。
- `mountView()` 同步调用适配器。只复制并冻结配置外层和尺寸，数据与主题归宿主所有。更新成功后才能切换 `current`。实例先释放，再逆序执行所有已登记的清理函数。挂载中断时保留原始错误。
- 具体适配器在 `playground/agent/src/chart.ts`、`dispatch.ts` 和 `views/` 中。测试切换、缩放和销毁时核对 SVG、监听器、指针状态与异步加载结果。
- 保持 [Playground 会话](../../playground/agent/src/session.ts) 的旧存档兼容性。[对话与报告适配](../../playground/agent/src/replay.ts) 负责把业务操作映射到通用事件，图表刷新和 SVG 导出留在宿主侧。

## 验证

运行 `pnpm test packages/runtime/tests playground/shared/tests/agent-revision.test.ts` 和 `RENDX_BROWSER=all pnpm test:pixel pixel/agent*.pixel.test.ts`。涉及回放时，按照[离线报告说明](../../docs/playground.md#用-capix-生成离线报告)安装独立依赖并运行 `node --test examples/capix/report.test.mjs`。新增公开入口时核对包体积、打包后的双模块导入和文档示例。
