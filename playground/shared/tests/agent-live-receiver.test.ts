// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { createLiveReceiver } from '../../agent/src/live-receiver';
import { orderFrames } from '../../agent/src/live-source';
import { orders } from '../../agent/src/protocol';

const turnId = 'turn-1';
const size = { width: 640, height: 300 };
const frames = [...orderFrames(turnId, orders)];
const [create, second, third] = frames;
const done = frames.at(-1)!;
const encode = (text: string) => new TextEncoder().encode(text);
const lines = (...records: unknown[]) => encode(records.map((record) => JSON.stringify(record) + '\n').join(''));

function observe() {
  const onCommit = vi.fn();
  const receiver = createLiveReceiver({ turnId, size, onCommit });
  return { receiver, onCommit };
}

describe('实时订单图接收端', () => {
  it('逐字节读取中文与 CRLF，同一会话按 day 补报，回调可读取提交后的游标和图表', () => {
    const counts: number[] = [];
    const receiver = createLiveReceiver({
      turnId,
      size,
      onCommit(frame, session) {
        expect(receiver.session).toBe(session);
        expect(receiver.seq).toBe(frame.seq);
        expect(receiver.revision).toBe(frame.baseRevision + Number(frame.payload.op !== 'done'));
        expect(receiver.done).toBe(frame.payload.op === 'done');
        const row = session.current.spec.data.find((item) => item.day === '周三');
        if (row) counts.push(Number(row.count));
      },
    });
    expect(receiver).toMatchObject({ seq: 0, revision: 0, session: undefined, done: false });
    for (const byte of encode(JSON.stringify(create) + '\r\n')) receiver.write(Uint8Array.of(byte));
    const session = receiver.session!;
    expect(session.request.data).toEqual([{ day: '周一', count: 78, status: '已到齐' }]);
    receiver.write(lines(...frames.slice(1), null));
    expect(receiver.session).toBe(session);
    expect(session.request.data).toEqual(orders.map(({ day, total }) => ({ day, count: total, status: '已到齐' })));
    expect(counts).toEqual([50, 50, 50, 50, 50, 96, 96]);
    expect(receiver).toMatchObject({ seq: 9, revision: 8, done: true });
  });

  it('断线丢弃半个汉字或缺 LF 的完整 JSON，重连允许从任意已提交帧重发', () => {
    const { receiver, onCommit } = observe();
    const bytes = lines(second);
    receiver.write(lines(create));
    receiver.write(bytes.subarray(0, bytes.findIndex((byte) => byte > 127) + 1));
    receiver.disconnect();
    receiver.write(bytes.subarray(0, -1));
    receiver.disconnect();
    expect(receiver.seq).toBe(1);
    const reordered = Object.fromEntries(Object.entries(second.payload).reverse());
    receiver.write(lines(second, create, { ...second, payload: reordered }, ...frames.slice(2, -1)));
    receiver.write(lines(done).subarray(0, -1));
    expect(receiver.done).toBe(false);
    receiver.write(Uint8Array.of(10));
    expect(onCommit.mock.calls.map(([frame]) => frame)).toEqual(frames);
  });

  it('严格校验外层字段、目标、顺序和首帧操作，拒绝后允许重新创建', () => {
    const { receiver, onCommit } = observe();
    for (const [bad, message] of [
      [null, '字段'],
      [{ ...create, extra: true }, '字段'],
      [{ ...create, protocolVersion: '1' }, '协议版本'],
      [{ ...create, viewId: 'other' }, '目标图表'],
      [{ ...create, payload: { ...create.payload, id: 'other' } }, '目标图表'],
      [{ ...create, turnId: 'turn-2' }, '轮次'],
      [{ ...create, seq: 0 }, '序号'],
      [{ ...create, seq: 1.5 }, '序号'],
      [{ ...create, seq: '1' }, '序号'],
      [second, '缺少'],
      [{ ...create, baseRevision: '0' }, '基线版本'],
      [{ ...create, payload: second.payload }, 'create'],
      [{ ...create, payload: done.payload }, 'create'],
    ] as const) {
      expect(() => receiver.write(lines(bad, create))).toThrow(message);
      expect(receiver.session).toBeUndefined();
    }
    receiver.write(lines(create));
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('重复冲突、缺号、过期版本和非法补丁不改变图表，丢弃同块余下的事件与残片', () => {
    const { receiver, onCommit } = observe();
    receiver.write(lines(create, second));
    const session = receiver.session!;
    const current = session.current;
    for (const [bad, message] of [
      [{ ...second, payload: third.payload }, '冲突'],
      [{ ...second, baseRevision: 0 }, '冲突'],
      [done, '缺少'],
      [{ ...third, baseRevision: 1 }, '基线版本'],
      [{ ...third, payload: create.payload }, 'op'],
      [{ ...third, payload: { ...third.payload, patch: { remove: ['周日'] } } }, 'patch.remove'],
    ] as const) {
      expect(() => receiver.write(lines(bad, third, done).subarray(0, -1))).toThrow(message);
      expect(receiver).toMatchObject({ seq: 2, revision: 2, done: false });
      expect(session.current).toBe(current);
    }
    receiver.write(lines(third));
    expect(receiver.session).toBe(session);
    expect(onCommit).toHaveBeenCalledTimes(3);
  });

  it('中途遇到坏行保留前一条有效事件，拒绝损坏的 UTF-8 和数值溢出', () => {
    const { receiver } = observe();
    const broken = lines(create, second, third);
    const firstLF = broken.indexOf(10);
    broken[broken.findIndex((byte, i) => i > firstLF && byte > 127)] = 255;
    expect(() => receiver.write(broken)).toThrow('UTF-8');
    expect(receiver.seq).toBe(1);
    expect(() => receiver.write(encode('{\n'))).toThrow('JSON');
    expect(() => receiver.write(encode(JSON.stringify(second).replace('112', '1e400') + '\n'))).toThrow('非有限');
    receiver.write(lines(second));
    expect(receiver.revision).toBe(2);
  });

  it('每轮按 LF 计入 1 MiB，重传不计入总量，超额后允许缩短末行重试', () => {
    const { receiver } = observe();
    const padded = (record: unknown) => {
      const bytes = lines(record);
      return encode(' '.repeat(64 * 1024 - bytes.length) + JSON.stringify(record) + '\r\n');
    };
    receiver.write(padded(create));
    receiver.write(padded(create));
    for (let seq = 2; seq <= 15; seq++) receiver.write(padded({ ...second, seq, baseRevision: seq - 1 }));
    const last = padded({ ...done, seq: 16, baseRevision: 15 });
    receiver.write(encode(' '));
    expect(() => receiver.write(last)).toThrow('1 MiB');
    expect(receiver.seq).toBe(15);
    receiver.write(last);
    expect(receiver.done).toBe(true);
  });

  it('按字节限制行长，容纳刚好 64 KiB 后的跨块 CRLF，每轮最多 128 帧', () => {
    const { receiver } = observe();
    const limit = 64 * 1024;
    const text = JSON.stringify(create);
    const padded = encode(text + ' '.repeat(limit - encode(text).length));
    receiver.write(padded);
    expect(() => receiver.write(encode(' '))).toThrow('64 KiB');
    receiver.write(padded);
    receiver.write(encode('\r'));
    receiver.write(encode('\n'));
    const patches = Array.from({ length: 127 }, (_, i) => ({ ...second, seq: i + 2, baseRevision: i + 1, payload: { op: 'patch', id: 'orders', patch: {} } }));
    receiver.write(lines(...patches));
    expect(() => receiver.write(lines({ ...done, seq: 129, baseRevision: 128 }))).toThrow('事件过多');
    expect(receiver).toMatchObject({ seq: 128, revision: 128, done: false });
  });

  it('取消可打断当前块，后续输入与断线均不能重新激活', () => {
    const { receiver, onCommit } = observe();
    onCommit.mockImplementationOnce(() => receiver.cancel());
    receiver.write(lines(create, second));
    receiver.disconnect();
    receiver.write(lines(null, ...frames));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(receiver).toMatchObject({ seq: 1, revision: 1, done: false });
  });
});
