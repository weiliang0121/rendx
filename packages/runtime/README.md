# @weiliang0121/rendx-runtime

为对话和报表管理多张图的版本、焦点与回放。支持把宿主结果表绑定为系列，按分类计算或变换数据，更新视图、导出 SVG 和释放资源。无运行时依赖。

## 安装

```bash
npm install @weiliang0121/rendx-runtime
```

## 用法

```ts
import { createFigureRuntime } from '@weiliang0121/rendx-runtime';

const figures = createFigureRuntime<{ mark: 'bar' | 'line'; days: string[] }>();
const first = figures.apply({ type: 'append', state: { mark: 'bar', days: ['周三', '周四'] } });
if (!first.ok) throw new Error(first.reason);

// 发问时记住目标，回复到达后用当时的版本提交。
const { target, state } = first.snapshot;
const result = figures.apply({ type: 'update', target, requireActive: true, state: { ...state, mark: 'line' } });
if (result.ok) console.log(result.snapshot.state);
else console.warn(result.reason);
```

每个会话创建一个实例。用 `preview()` 预检，`apply()` 提交。旧版本会返回 `stale`，当前图保持不变。宿主保存成功事件，调用 `replayFigures()` 可重建状态。用 `calculateSeries()` 对指定范围内的数据求和、计算差值和占比或排名。用 `transformSeries()` 筛选、分组聚合、计算同比和环比、排序或截取，原数据保持不变。已有结果表用 `createSeriesDataset(schema, rows)` 建立快照，只把 `schema` 提供给模型。调用 `bind()` 校验版本和字段，保留宿主提供的所有行及原顺序。已有系列用 `createSeriesReferences()` 生成数据集、分类和系列 ID，在执行前核对引用。用 `mountView()` 挂载宿主提供的适配器，调用 `update()` 传入数据、尺寸或主题。移除视图时调用 `dispose()`。

## 参考

`createFigureRuntime`、`replayFigures`、`calculateSeries`、`transformSeries`、`createSeriesReferences`、`createSeriesDataset`、`readDatasetSchema`、`mountView`

- [使用文档](https://weiliang0121.github.io/rendx/packages/runtime.html)
- [Agent 接入与导出](https://weiliang0121.github.io/rendx/chart/agent-harness.html)
- [Playground 示例](https://weiliang0121.github.io/rendx/playground.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/runtime/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/runtime/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/runtime/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
