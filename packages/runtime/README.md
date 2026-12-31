# @weiliang0121/rendx-runtime

为对话和报表管理多张图的版本、焦点与回放。宿主可以通过同一接口更新视图、导出 SVG 和释放资源。无运行时依赖。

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

每个会话创建一个实例。用 `preview()` 预检，`apply()` 提交。旧版本会返回 `stale`，当前图保持不变。宿主保存成功事件，调用 `replayFigures()` 可重建状态。用 `mountView()` 挂载宿主提供的适配器，调用 `update()` 传入数据、尺寸或主题。移除视图时调用 `dispose()`。

## 参考

`createFigureRuntime`、`replayFigures`、`mountView`

- [使用文档](https://weiliang0121.github.io/rendx/packages/runtime.html)
- [对话页如何定位目标图](https://weiliang0121.github.io/rendx/agent/runtime.html)
- [Playground 示例](https://weiliang0121.github.io/rendx/playground.html)
- [源码](https://github.com/weiliang0121/rendx/tree/main/packages/runtime/src) · [维护指南](https://github.com/weiliang0121/rendx/blob/main/packages/runtime/AGENTS.md)
- [版本记录](https://github.com/weiliang0121/rendx/blob/main/packages/runtime/CHANGELOG.md)

## 许可证

[MIT](./LICENSE)
