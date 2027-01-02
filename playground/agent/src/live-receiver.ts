import { createChartStream } from '@weiliang0121/rendx-chart-plugin';

import type { ChartSession } from '@weiliang0121/rendx-chart-plugin';
import type { LiveFrame } from './live-source';

interface LiveReceiverOptions {
  turnId: string;
  size: { width: number; height: number };
  expected?: LiveFrame[];
  onCommit(frame: LiveFrame, session: ChartSession): void;
}

// 与本地服务一致，行长不计 CRLF，事件数包含 done。
const MAX_LINE_BYTES = 64 * 1024;
const MAX_FRAMES = 128;
const MAX_TURN_BYTES = 1024 * 1024;
const FIELDS = ['protocolVersion', 'viewId', 'turnId', 'seq', 'baseRevision', 'payload'];

function parseFrame(bytes: Uint8Array, turnId: string): LiveFrame {
  let frame: LiveFrame;
  try {
    frame = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error('实时图表事件不是有效的 UTF-8 JSON。');
  }
  if (!frame || typeof frame !== 'object' || Object.keys(frame).some((key) => !FIELDS.includes(key))) throw new Error('实时图表事件字段无效。');
  if (frame.protocolVersion !== 1) throw new Error('实时图表协议版本不匹配。');
  if (frame.turnId !== turnId) throw new Error('实时图表轮次不匹配。');
  if (frame.viewId !== 'orders' || frame.payload?.id !== frame.viewId) throw new Error('实时事件的目标图表不匹配。');
  if (!Number.isSafeInteger(frame.seq) || frame.seq < 1) throw new Error('实时图表事件序号无效。');
  if (frame.seq > MAX_FRAMES) throw new Error('实时图表事件过多。');
  return frame;
}

// 重传时忽略对象键顺序，保留数组顺序。重新编码前拒绝会被 JSON.stringify 转成 null 的溢出数值。
function encodePayload(payload: LiveFrame['payload']) {
  return JSON.stringify(payload, (_, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('实时图表事件包含非有限数值。');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    );
  });
}

/** 只在收到 LF 后提交一帧。断线或出错时可从最后一次成功的 seq 继续接收。 */
export function createLiveReceiver({ turnId, size, expected, onCommit }: LiveReceiverOptions) {
  const line = new Uint8Array(MAX_LINE_BYTES + 1);
  let pending = 0;
  const committed: string[] = [];
  let committedBytes = 0;
  let revision = 0;
  const stream = createChartStream({
    size,
    onError({ path, message }) {
      throw new Error(`第 ${committed.length + 1} 个图表事件无效（${path}）${message}`);
    },
  });

  function accept(record: Uint8Array) {
    const frame = parseFrame(record, turnId);
    const { seq, baseRevision, payload } = frame;
    const next = committed.length + 1;
    if (seq > next) throw new Error(`实时图表缺少序号为 ${next} 的事件。`);
    const event = encodePayload(payload);
    if (seq < next) {
      if (baseRevision !== seq - 1 || event !== committed[seq - 1]) throw new Error(`实时图表序号 ${seq} 的事件冲突。`);
      return;
    }
    if (baseRevision !== revision) throw new Error(`实时图表基线版本不匹配，应为 ${revision}。`);
    // 固定订单示例只保存游标，先核对该事件可由本地序列重建。
    if (expected && (seq > expected.length || event !== encodePayload(expected[seq - 1].payload))) throw new Error('本轮事件与订单示例不符，请重新开始。');
    // 按服务端的 LF 计入总量，重传不重复占用额度。
    const bytes = record.length + 1;
    if (committedBytes + bytes > MAX_TURN_BYTES) throw new Error('本轮实时图表事件总量超过 1 MiB。');
    stream.write(event + '\n');
    committed.push(event);
    committedBytes += bytes;
    if (payload.op !== 'done') revision++;
    onCommit(frame, stream.session!);
  }

  return {
    get seq() {
      return committed.length;
    },
    get revision() {
      return revision;
    },
    get session() {
      return stream.session;
    },
    get done() {
      return stream.status === 'done';
    },
    write(bytes: Uint8Array) {
      let start = 0;
      while (start < bytes.length && stream.status !== 'cancelled' && stream.status !== 'done') {
        const lf = bytes.indexOf(10, start);
        const part = bytes.subarray(start, lf < 0 ? bytes.length : lf);
        const length = pending + part.length;
        const cr = (part.length ? part[part.length - 1] : line[pending - 1]) === 13;
        const contentLength = cr ? length - 1 : length;
        if (contentLength > MAX_LINE_BYTES) {
          pending = 0;
          throw new Error('实时图表事件单行超过 64 KiB。');
        }
        line.set(part, pending);
        pending = length;
        if (lf < 0) return;
        pending = 0;
        accept(line.subarray(0, contentLength));
        start = lf + 1;
      }
    },
    disconnect() {
      pending = 0;
    },
    cancel() {
      pending = 0;
      stream.cancel();
    },
  };
}
