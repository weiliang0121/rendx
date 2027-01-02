# Runtime 维护指南

## 职责和入口

[公开入口](./src/main.ts) 导出 `createFigureRuntime()`、`replayFigures()`、`readDatasetSchema()`、`createSeriesDataset()`、`calculateSeries()`、`createSeriesReferences()`、`transformSeries()`、`mountView()` 和对应类型。[事件处理](./src/runtime.ts) 负责图号分配、焦点、版本比较和顺序回放。[快照复制](./src/state.ts) 隔离外部输入并冻结数据。[字段绑定](./src/binding.ts) 将宿主提供的结果表映射为同单位系列。[系列计算](./src/series.ts) 处理按标签对齐的数值。[数据引用](./src/references.ts) 生成数据集和名称标识。[系列变换](./src/transform.ts) 复用同一套数据校验和十进制运算。[视图管理](./src/view.ts) 负责挂载、更新、SVG 导出和清理。公开用法见[图表状态与视图管理](../../docs/packages/runtime.md)。

本包同时服务浏览器和 Node.js。保持零运行时依赖。具体的图表声明、模型调用、DOM、文件读写和会话归档由宿主处理。

## 维护约束

- 图号与版本从 0 开始。只在追加成功时分配图号，只在更新成功时增加版本。`activate` 控制是否切换焦点，`requireActive` 控制是否允许更新非当前图。
- `preview` 和 `apply` 共用检查顺序。拒绝或宿主校验抛错时不得改变图数、版本或当前图。拒绝校验回调中的重入写入。
- 只复用已由本包递归冻结的子树。不要把外部传入的浅冻结对象当作可信快照。回放用同一套事件处理逻辑，首个错误须带事件索引。
- `readDatasetSchema()` 只复制并冻结公开字段说明。`createSeriesDataset()` 只读行上的自有数据属性，按列保存快照。`bind()` 逐项核对宿主指定的 ID、版本、字段角色和单位。拒绝额外参数，保留原文、行顺序和系列顺序。宿主负责权限、取数、汇总和版本更新。绑定层不做查询、隐式排序、类型转换或缺值填充。
- `calculateSeries()` 只读宿主已选定范围的系列。校验标签和系列名唯一、值有限且对齐。最大绝对差保留全部并列标签，排名按原顺序保留并列项并跳号。占比以非负系列的正合计为分母，返回 0 到 100 的百分数。范围、单位和展示精度由宿主处理。
- `createSeriesReferences()` 复用系列校验并要求至少一个系列。数据集按 `[namespace, labels, [[name, values], …]]` 做 JSON 序列化，默认命名空间为空字符串。数据集和原始名称均按 UTF-16 码元逐个异或、乘以 FNV-1a 的 64 位素数并保留低 64 位。数据集取十进制末 15 位加前缀 D，标签和系列各取末 6 位加 L 和 S，位数不足补前导零。
- 名称 ID 按输入顺序返回，重排时跟随原文。只对同域冲突组按原文的 UTF-16 码元升序追加从 1 开始的序号。增删冲突成员可能改变该组 ID。宿主须先核对数据集和引用范围，不能用这些标识授权。修改算法前核对[固定回放样例](./tests/references.test.ts)和存档兼容性。
- `transformSeries()` 按选择系列与标签、筛选、分组聚合、计算变化率、稳定排序、截取的顺序执行。每个剩余标签恰好归属一组。变化率按统一格式的日历标签查找上期或去年同期，缺基期记入 `skipped`，遇到非正基数或空结果时抛错。
- `mountView()` 同步调用适配器。只复制并冻结配置外层和尺寸，数据与主题归宿主所有。更新成功后才能切换 `current`。实例先释放，再逆序执行所有已登记的清理函数。挂载中断时保留原始错误。
- 具体适配器在 `playground/agent/src/chart.ts`、`dispatch.ts` 和 `views/` 中。测试切换、缩放和销毁时核对 SVG、监听器、指针状态与异步加载结果。
- 保持 [Playground 会话](../../playground/agent/src/session.ts) 的旧存档兼容性。[对话与报告适配](../../playground/agent/src/replay.ts) 负责把业务操作映射到通用事件，图表刷新和 SVG 导出留在宿主侧。

## 验证

运行 `pnpm test packages/runtime/tests playground/shared/tests/agent-revision.test.ts` 和 `RENDX_BROWSER=all pnpm test:pixel pixel/agent*.pixel.test.ts`。涉及回放时，按照[离线报告说明](../../maintenance/playground.md#用-capix-生成离线报告)安装独立依赖并运行 `node --test examples/capix/report.test.mjs`。新增公开入口时核对包体积、打包后的双模块导入和文档示例。
