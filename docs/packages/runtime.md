# 图表状态与回放

一段对话里有两张图。用户对图 1 发出追问，等待时又把选区从一周改为三天。旧回复回来时，宿主需要知道这份结果还能不能用。

`@weiliang0121/rendx-runtime` 为每张图分配编号和版本，帮助宿主判断回复是否过期。它没有运行时依赖，可用于浏览器和 Node.js。渲染一张图用 [ChartSession](/chart/agent-harness#更新已有图表)，管理多张图的更新顺序用 Runtime。

## 首次绘图和追问

每段对话创建一个实例。把要恢复的内容放入 `state`，例如图形类型、数据集引用和选区。模型收到哪些内容由宿主决定。发问时保存 `snapshot.target`，收到回复后带着这个目标提交。

```ts
import { createFigureRuntime } from '@weiliang0121/rendx-runtime';

interface WeatherView {
  city: string;
  mark: 'line' | 'bar';
  days: string[];
}

const figures = createFigureRuntime<WeatherView>({
  canUpdate: (current, next) => current.city === next.city,
});

const first = figures.apply({
  type: 'append',
  state: { city: '杭州', mark: 'line', days: ['周一', '周二', '周三'] },
});
if (!first.ok) throw new Error(first.reason);
const { target, state } = first.snapshot;

// 回复到达前，用户把范围改为周三。图 0 的版本从 0 变为 1。
figures.apply({ type: 'update', target, state: { ...state, days: ['周三'] } });

// 旧回复仍基于版本 0。保留用户刚才的修改。
const late = figures.apply({ type: 'update', target, requireActive: true, state: { ...state, mark: 'bar' } });
if (!late.ok) console.log(late.reason); // stale
console.log(figures.active?.state.days); // ['周三']
```

图号在单个实例内有效。界面可以从 1 开始展示，内部 `figure` 与 `revision` 都从 0 开始。跨对话传递结果时，宿主还要核对会话 ID。把迟到的结果另存为新图时，用 `append` 并传入 `activate: false`，避免切走用户正在看的图。

## 事件和结果

| `FigureEvent<T>` | 必填字段          | 行为                                                           |
| ---------------- | ----------------- | -------------------------------------------------------------- |
| `append`         | `state`           | 追加一张图，初始版本为 0，默认切换到该图                       |
| `focus`          | `figure`          | 切换到已有图，保持版本不变                                     |
| `update`         | `target`、`state` | 目标图号和版本必须匹配，成功后用完整新状态替换旧状态，版本加一 |

`append` 和 `update` 都支持 `activate: false`，即维持当前焦点。`update` 还支持 `requireActive: true`，只有目标仍为当前图时才允许更新。后台刷新另一张图时可以省略 `requireActive`，同时传入 `activate: false`。

- `size` 是图表总数。`get(figure)` 查询指定图，`active` 读取当前图。不存在时返回 `undefined`。
- `preview(event)` 校验并返回预计结果，不分配图号或提交版本。`apply(event)` 在提交时重新检查。两次调用之间可能有其他操作。
- 成功返回 `{ ok: true, snapshot: { target, state } }`。失败返回 `{ ok: false, reason }`，保留原状态和焦点。

| `reason`       | 含义                                         | 宿主可以怎样处理               |
| -------------- | -------------------------------------------- | ------------------------------ |
| `invalid`      | 事件、目标格式或状态无效，也可能在校验中重入 | 检查数据与校验回调             |
| `missing`      | 图号不存在                                   | 检查会话与图号                 |
| `stale`        | 目标版本已改变                               | 用最新选区重新提问，或另存新图 |
| `inactive`     | 要求目标是当前图，但焦点已切走               | 保留焦点，提示用户查看结果     |
| `incompatible` | `canUpdate` 拒绝替换                         | 核对数据来源，必要时另开一张图 |

### 状态和校验

状态使用 JSON 数据。数字必须有限，数组必须连续，普通对象中值为 `undefined` 的可选字段会省略。循环引用、函数、访问器和 `Date` 等实例不能作为图表数据。成功的快照会递归冻结，宿主应构造新状态再提交。画布、插件和文件句柄可以由宿主按图号单独保存。

从外部读取数据时，先限制输入大小，核对会话归属，再用 `validate(state)` 检查每份新增或更新的状态。`canUpdate(current, next)` 用于判断同一张图能否接收这份新状态。两个回调都应同步返回布尔值，避免副作用。回调抛出的异常会交给调用方，当前操作不会提交。

## 在另一个宿主回放

Runtime 只保留每张图的最新快照。需要回放时，由宿主按提交顺序记录成功事件，包括切换焦点的操作。保存时复制事件数据，避免原始对象之后被修改。下面的例子在新的实例中恢复两张图和一次后台更新。

```ts
import { replayFigures } from '@weiliang0121/rendx-runtime';
import type { FigureEvent } from '@weiliang0121/rendx-runtime';

const events: FigureEvent<{ region: string; total: number }>[] = [
  { type: 'append', state: { region: '华东', total: 120 } },
  { type: 'append', state: { region: '华南', total: 90 } },
  { type: 'update', target: { figure: 0, revision: 0 }, state: { region: '华东', total: 126 }, activate: false },
];

const restored = replayFigures(events);
console.log(restored.active?.state.region); // 华南
console.log(restored.get(0)?.state.total); // 126
```

`replayFigures(events, options)` 接收可迭代的事件序列。应传入与原宿主一致的校验规则。遇到被拒绝的事件会立即抛出 `RangeError`，包含从 0 开始的事件位置和原因。回退到某一步可以只回放前几条。已有的业务归档也可以逐条转换后调用 `apply()`，参考 [Playground 和 CAPiX 的适配方式](/agent/runtime#从会话到独立报告)。

## 交给图表插件绘制

下面的 Node.js 示例还需要 `@weiliang0121/rendx-chart-plugin`。宿主在接收请求时校验数据，在导出时根据输出尺寸重新排版。

```ts
import { createFigureRuntime } from '@weiliang0121/rendx-runtime';
import { renderChartSVG, safeParseChartRequest } from '@weiliang0121/rendx-chart-plugin';
import type { ChartRequest } from '@weiliang0121/rendx-chart-plugin';

const size = { width: 480, height: 260 };
const figures = createFigureRuntime<ChartRequest>({
  validate: (state) => safeParseChartRequest(state, { size }).success,
});
const result = figures.apply({
  type: 'append',
  state: {
    data: [
      { city: '杭州', temperature: 21 },
      { city: '宁波', temperature: 23 },
    ],
    plot: 'auto',
    mark: 'bar',
    channels: { x: 'city', y: 'temperature' },
  },
});
if (!result.ok) throw new Error(result.reason);
const parsed = safeParseChartRequest(result.snapshot.state, { size });
if (!parsed.success) throw new Error('无法绘制这张图');
const svg = renderChartSVG(parsed.data.spec, { ...size, title: '城市气温' });
console.log(svg);
```

使用命名数据集时，宿主还要保存相应的数据版本。只保存数据集名称无法保证将来重放得到相同结果。要处理分块到达的图表补丁，请继续看[流式绘图](/chart/streaming)。
