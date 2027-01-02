# Agent 流式绘图

一张图对应一个 `createChartStream()` 接收器。新图依次发送 `create`、零到多条 `patch`、`done`。续写[已有会话](./agent-harness#更新已有图表)时省略 `create`。

## 约定每行的内容

每行一个完整的 JSON 对象，用 LF 或 CRLF 分隔。下面四行 NDJSON 先画周一，再追加周二并更正周一。

```json
{"op":"create","id":"sales","spec":{"key":"day","data":[{"day":"周一","n":76}],"channels":{"x":"day","y":"n"},"mark":"bar"}}
{"op":"patch","id":"sales","patch":{"upsert":[{"day":"周二","n":118}]}}
{"op":"patch","id":"sales","patch":{"upsert":[{"day":"周一","n":80}]}}
{"op":"done","id":"sales"}
```

| 事件     | 接收器如何处理                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `create` | 用 `spec` 创建[图表会话](./agent-harness#更新已有图表)，将 `id` 作为图表实例名。`spec` 遵循 `ChartRequest`，可以先用 `data: []` 建图。 |
| `patch`  | 将 `patch` 交给已有会话的 `safeUpdate()`。按键增删需要内联数据和唯一的 `key`。每张图按接收顺序更新。                                   |
| `done`   | 完成本轮接收，保留图表和会话。之后送到同一个接收器的内容会被忽略。                                                                     |

`chartStreamEventSchema` 约束单条事件。接收器检查顺序和 `id`。同一张图始终用同一个 `id`，不能为空或含有空白、冒号。`spec.id` 如有值，须与外层 `id` 一致。

### 验证接收结果

下面在 Node.js 或浏览器中复现相同结果。第一轮先建空图，再把更正后的两行订单合并到一条补丁里。下一轮复用原会话切换成折线图。

```ts
import { createChartStream } from '@weiliang0121/rendx-chart-plugin';
import type { ChartStreamError } from '@weiliang0121/rendx-chart-plugin';

const errors: ChartStreamError[] = [];
const onError = (error: ChartStreamError) => errors.push(error);
const stream = createChartStream({ onError });
stream.write('{"op":"create","id":"sales","spec":{"key":"day","data":[],"channels":{"x":"day","y":"n"},"mark":"bar"}}\n');
stream.write('{"op":"patch","id":"sales","patch":{"upsert":[{"day":"周一","n":80},{"day":"周二","n":118}]}}\n');
stream.write('{"op":"done","id":"sales"}');
stream.end();

const session = stream.session;
if (!session || stream.status !== 'done' || errors.length) throw new Error('订单未完整接收');
console.log(session.current.spec.data); // [{ day: '周一', n: 80 }, { day: '周二', n: 118 }]

const next = createChartStream({ session, onError });
next.write('{"op":"patch","id":"sales","patch":{"mark":"line"}}\n');
next.write('{"op":"done","id":"sales"}\n');
next.end();
console.log(next.status, errors.length, session.request.mark); // done 0 line
```

`done` 只表示收到了结束事件。需要完整数据时，还要检查 `onError` 是否记录过错行。用 `session.current` 中的 `spec` 和 `size` [导出当前图](./agent-harness#导出图片)。

## 从网络分块到画面

`write()` 接受字符串或 UTF-8 字节。一块可以跨多行，也可以在汉字的字节中间截断。完整行同步生效，半行留到下一块或 `end()`。

- 使用 SSE 时，宿主提取 NDJSON 文本并保留原始换行。去掉 `data:` 前缀、解释文字和 Markdown 围栏。
- 工具参数分段返回时，按调用 ID 收集片段，等参数完整并通过校验后再生成图表事件。

下面的浏览器函数接收一个已挂载的 `App`。服务端应在每批数据就绪后发送一行，避免等到整段响应结束才发出。把 `AbortController.signal` 传给函数，用户停止生成时调用同一控制器的 `abort()`。

```ts
import { createChartStream } from '@weiliang0121/rendx-chart-plugin';
import type { ChartSession } from '@weiliang0121/rendx-chart-plugin';
import type { App } from '@weiliang0121/rendx-engine';

export async function drawStream(url: string, app: App, signal: AbortSignal, session?: ChartSession) {
  let frame: number | undefined;
  const stream = createChartStream({
    session,
    size: { width: app.cfg.width, height: app.cfg.height },
    onChange(current, op) {
      if (op === 'create') app.use(current.chart);
      if (op === 'done' || frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        app.render();
      });
    },
    onError({ line, path, message }) {
      console.warn('第', line, '行', path, message);
    },
  });

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) throw new Error('图表请求失败 ' + response.status);
    reader = response.body.getReader();
    while (stream.status !== 'done') {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        stream.end();
        break;
      }
      stream.write(value);
    }
  } catch (error) {
    stream.cancel();
    if (!signal.aborted) {
      if (!session && stream.session) app.unuse(stream.session.chart);
      throw error;
    }
  } finally {
    if (reader) {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      app.render();
    }
  }
  return stream;
}
```

`onChange` 在每条成功的事件后同步调用。上例用 `requestAnimationFrame` 合并同一帧的画布绘制。每条数据补丁仍会执行校验、数据变换和布局。高频数据可以把多行放在同一条 `upsert` 里，每个键在这一批中只出现一次。已知分类或数值范围时，可以显式指定 `scale.domain`，减少数据到达时的轴跳动。

用户在接收过程中调用 `abort()` 时，`drawStream()` 返回状态为 `cancelled` 的接收器。已经画出的图会保留，可以用 `stream.session` 续写。如果新图还没创建，`stream.session` 为 `undefined`。网络请求或读取意外失败时，示例会卸载本次新建的图表并抛出异常，方便用相同的 `id` 重试。若调用时传入了已有会话，图表和已生效的补丁都会保留。

## 错行、截断与下一轮

`onError` 返回从 1 开始的行号、字段路径和原因。比如某行缺少 `day`，会报告 `patch.upsert[0].day`。接收器保留上一次有效图表并继续读下一行。空行也计入行号。`maxLineLength` 默认限制每行 1,048,576 个 UTF-16 码元，超长时跳到下一个换行符。

| 场景             | 宿主处理                                                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 正常读到传输末尾 | 调用 `end()` 处理没有换行符的末行。收到 `done` 后状态为 `done`，缺少它则报告截断，状态为 `failed`。                                    |
| 用户取消         | 调用 `cancel()` 丢弃半行，状态变为 `cancelled`。宿主另行中止网络请求。已经应用的更改会保留。                                           |
| 下一轮继续改图   | 把上一轮返回的 `stream.session` 传给新的接收器。已有具名会话从 `active` 开始，直接发同一 `id` 的 `patch` 和 `done`，无需重新安装插件。 |
| 关闭图表         | 停止接收后调用 `app.unuse(session.chart)`。如果整个页面都要卸载，调用 `app.dispose()`。                                                |

新图在 `create` 成功前为 `pending`，成功后为 `active`。`size` 和 `datasets` 只在创建时读取。已有会话的尺寸和数据集由宿主通过 [`session.update()`](./agent-harness#更新已有图表) 更新。

[流式订单演示](/playground#流式订单演示)在浏览器里模拟断线续传。接入 HTTP 服务后，重连时，宿主保留图表会话，按轮次和序号过滤重复消息，再移除外层的续传字段。图表接收器只处理 `create`、`patch` 和 `done`。

在 [Playground 的流式绘图示例](/playground#请求更新)中点「暂停」和「下一条」，观察每条消息如何改变订单总数。「选中日期后追问」的第二轮复用原会话。点击「错误字段」后，接收器会报告 `patch.channels.y`。点击「合计不符」时，宿主在发出补丁前就能发现渠道合计偏差。点击「按渠道拆分」可继续使用原图。

## 多图追问

每张图单独保存接收器和会话。`id` 只能区分图表，同一张图的选区改变后，旧回复仍可能带着有效的 `id`。发问时用 [Runtime 保存图号和版本](/packages/runtime#首次绘图和追问)。需要整轮校验后才更新原图时，用独立会话接收并检查结果，提交成功后再替换画面。
