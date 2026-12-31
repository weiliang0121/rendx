# Agent 流式绘图

让 Agent 先发图形、字段和首批数据。宿主收到第一行就画图，后续行可以补录、更正或切换图形。打开 [Playground 的流式绘图示例](/playground#请求更新)，点「暂停」和「下一条」，观察每条消息如何改变订单总数。

## 约定每行的内容

为图表单独留一条 NDJSON 流。每行写一个完整 JSON 对象，用换行符分隔。`chartStreamEventSchema` 描述单条事件的结构。使用模型工具调用时，宿主要先取得完整参数，再[生成图表事件](/agent/runtime#流式传输的三道边界)。以下四行先画周一，再追加周二并更正周一。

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

一个接收器只处理一个 `id`。标识不能为空或含有空白、冒号。若 `spec.id` 也有值，它要与外层 `id` 一致。多张图由宿主分别管理接收器和会话。

## 从网络分块到画面

`write()` 接受字符串或 UTF-8 字节。一次调用可以包含几行，也可以只有半个汉字的字节。接收器会保留未完成的行，等到 LF 或 CRLF 才解析。若 Agent 服务通过 SSE 传输文本片段，先在宿主中取出模型生成的 NDJSON 文本，按原顺序调用 `write()`，保留原始换行。不要把 SSE 的 `data:` 前缀、解释文字或 Markdown 围栏送入接收器。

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

新图在 `create` 成功前为 `pending`，成功后为 `active`。`size` 和 `datasets` 只在创建时读取。已有会话的尺寸和数据集由宿主通过 [`session.update()`](./agent-harness#更新已有图表) 更新。状态 `done` 表示收到了结束事件，宿主仍需检查 `onError` 记录，才能判断是否有行被跳过。

要试验 HTTP 断线续传，请打开[流式订单演示](/playground#流式订单演示)。宿主按轮次和序号过滤重传，保留已有的图表会话。外层的[续传字段](/agent/runtime#一张图如何断线续传)由宿主解析，传给图表接收器的仍是上面的三种事件。

在 [Playground 的「选中日期后追问」](/playground#请求更新)中，第二轮复用原会话。点击「错误字段」后，接收器会报告 `patch.channels.y`。点击「合计不符」时，宿主在发出补丁前就能发现渠道合计偏差。点击「按渠道拆分」可继续使用原图。
