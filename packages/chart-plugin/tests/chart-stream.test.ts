// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { chartStreamEventSchema, createChartSession, createChartStream } from '../src/main';

import type { ChartStreamError, ChartStreamOptions, ResolvedChartRequest } from '../src/main';

const id = 'sales';
const spec = { key: 'day', data: [], channels: { x: 'day', y: 'n' }, mark: 'bar' };
const create = { op: 'create', id, spec };
const patch = { op: 'patch', id, patch: { upsert: [{ day: '周一', n: 33 }] } };
const done = { op: 'done', id };
const lines = (...events: unknown[]) => events.map((event) => JSON.stringify(event) + '\n').join('');

function observe(options: Omit<ChartStreamOptions, 'onChange' | 'onError'> = {}) {
  const changes: [string, ResolvedChartRequest][] = [];
  const errors: ChartStreamError[] = [];
  const stream = createChartStream({
    ...options,
    onChange: (session, op) => changes.push([op, session.current]),
    onError: (error) => errors.push(error),
  });
  return { stream, changes, errors };
}

describe('ChartStream', () => {
  it('事件 Schema 可独立序列化并解析所有引用，各操作只允许自己的字段', () => {
    const refs = new Set<string>();
    const schema = JSON.parse(JSON.stringify(chartStreamEventSchema), (key, value) => {
      if (key === '$ref') refs.add(value);
      return value;
    });
    expect(refs.size).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(ref).toMatch(/^#\//);
      expect(schema).toHaveProperty(ref.slice(2).split('/'));
    }
    const events = [create, patch, done].map((event) => ({
      properties: { op: { enum: [event.op] } },
      required: Object.keys(event),
      additionalProperties: false,
    }));
    expect(schema.oneOf).toMatchObject(events);
  });

  it('创建接收器时拒绝无标识会话和无效的单行长度', () => {
    expect(() => observe({ session: createChartSession(spec) })).toThrow(/id/);
    for (const maxLineLength of [0, 1.5, Infinity]) expect(() => observe({ maxLineLength })).toThrow(/maxLineLength/);
  });

  it('逐字节读取 UTF-8 和 CRLF，按行同步提交，结束时处理无换行的 done', () => {
    const { stream, changes, errors } = observe();
    expect(stream.status).toBe('pending');
    expect(stream.session).toBeUndefined();
    const text = lines(create, patch).replaceAll('\n', '\r\n') + JSON.stringify(done);
    for (const byte of new TextEncoder().encode(text)) stream.write(Uint8Array.of(byte));
    const session = createChartSession({ ...spec, id });
    const initial = session.current;
    const updated = session.update(patch.patch);
    expect(stream.status).toBe('active');
    expect(changes).toEqual([
      ['create', initial],
      ['patch', updated],
    ]);
    expect(stream.session?.request).toEqual(session.request);
    stream.end();
    expect(stream.status).toBe('done');
    expect(changes[2]).toEqual(['done', updated]);
    expect(errors).toEqual([]);
  });

  it('损坏的 UTF-8 不会变成替换字符写入会话，同一块的下一行仍可提交', () => {
    const { stream, errors } = observe();
    const bytes = new TextEncoder().encode(lines(create, patch, patch, done));
    bytes[bytes.findIndex((byte) => byte > 127)] = 255;
    stream.write(bytes);
    expect(errors).toMatchObject([{ line: 2, path: '$' }]);
    expect(stream.session?.request.data).toEqual(patch.patch.upsert);
    expect(stream.status).toBe('done');
  });

  it('同一块内复用宿主数据集与尺寸，done 后忽略剩余行和后续调用', () => {
    const options = { datasets: new Map([['daily', patch.patch.upsert]]), size: { width: 320, height: 180 } };
    const request = { ...spec, id, data: { dataset: 'daily' } };
    const { stream, changes, errors } = observe(options);
    stream.write(lines({ ...create, spec: request }, done, patch, null));
    stream.write(lines(create));
    stream.end();
    stream.cancel();
    expect(stream.status).toBe('done');
    expect(stream.session?.current).toEqual(createChartSession(request, options).current);
    expect(changes.map(([op]) => op)).toEqual(['create', 'done']);
    expect(errors).toEqual([]);
  });

  it('跳过空行，按原始行号报告语法、顺序、标识和请求错误，允许重新创建', () => {
    const { stream, changes, errors } = observe();
    const invalid = { ...spec, data: patch.patch.upsert, channels: { ...spec.channels, y: 'missing' } };
    stream.write('\r\n \t\n{\n' + lines(null, { op: 'update', id }, patch, done));
    stream.write(lines({ ...create, id: '' }, { ...create, spec: { ...spec, id: 'other' } }, { ...create, spec: invalid }));
    expect(stream.status).toBe('pending');
    expect(stream.session).toBeUndefined();
    expect(changes).toEqual([]);
    expect(errors).toMatchObject([
      { line: 3, path: '$' },
      { line: 4, path: '$' },
      { line: 5, path: 'op' },
      { line: 6, path: 'op' },
      { line: 7, path: 'op' },
      { line: 8, path: 'id' },
      { line: 9, path: 'spec.id' },
      { line: 10, path: 'spec.channels.y' },
    ]);
    expect(errors.every(({ message }) => message.length > 0)).toBe(true);
    stream.write(lines(create, done));
    expect(stream.status).toBe('done');
  });

  it('续写已有会话时拒绝重复创建、跨图操作、额外字段和非法补丁，出错后原图仍可更新', () => {
    const first = observe().stream;
    first.write(lines(create, done));
    const session = first.session!;
    const initial = session.current;
    const { stream, changes, errors } = observe({ session });
    expect(stream.status).toBe('active');
    stream.write(lines(create, { ...patch, id: 'other' }, { ...done, id: 'other' }, { ...done, patch: {} }));
    const invalid = { ...patch.patch, channels: { ...spec.channels, y: 'missing' } };
    stream.write(lines({ ...patch, patch: JSON.stringify(patch.patch) }, { ...patch, patch: invalid }));
    stream.write('{"op":"patch","id":"sales","patch":{"upsert":[{"day":"周一","n":1e400}]}}\n');
    expect(errors.map(({ path }) => path)).toEqual(['op', 'id', 'id', 'patch', 'patch', 'patch.channels.y', 'patch.upsert[0].n']);
    expect(changes).toEqual([]);
    expect(session.current).toBe(initial);
    stream.write(lines(patch, done));
    expect(stream.status).toBe('done');
    expect(stream.session).toBe(session);
    expect(session.request.data).toEqual(patch.patch.upsert);
  });

  it('按 UTF-16 长度限制单行，跨块丢弃超长行且只报错一次，从下一行恢复', () => {
    const record = JSON.stringify(patch);
    const session = createChartSession({ ...spec, id });
    const { stream, errors } = observe({ session, maxLineLength: record.length });
    stream.write(record.replace('周一', '周🌙') + '\n');
    stream.write(record.slice(0, 10));
    stream.write(record.slice(10) + 'x');
    stream.write(record + '\n' + lines(patch, done));
    expect(errors).toMatchObject([
      { line: 1, path: '$' },
      { line: 2, path: '$' },
    ]);
    expect(session.request.data).toEqual(patch.patch.upsert);
    expect(stream.status).toBe('done');
  });

  it('恰好达到长度上限时，跨块的 CRLF 不计入行长', () => {
    const record = JSON.stringify(create);
    const { stream, errors } = observe({ maxLineLength: record.length });
    stream.write(record + '\r');
    expect(stream.status).toBe('pending');
    expect(errors).toEqual([]);
    stream.write('\n' + lines(done));
    expect(stream.status).toBe('done');
    expect(errors).toEqual([]);
  });

  it.each(['cancel', 'end'] as const)('%s 后不再接受输入，只有意外结束会提交末行并报告缺少 done', (action) => {
    const { stream, changes, errors } = observe();
    stream.write(lines(create) + JSON.stringify(patch));
    stream[action]();
    stream.write(lines(patch, done));
    stream.end();
    stream.cancel();
    const cancelled = action === 'cancel';
    expect(stream.status).toBe(cancelled ? 'cancelled' : 'failed');
    expect(stream.session?.request.data).toEqual(cancelled ? [] : patch.patch.upsert);
    expect(changes.map(([op]) => op)).toEqual(cancelled ? ['create'] : ['create', 'patch']);
    expect(errors).toHaveLength(cancelled ? 0 : 1);
  });
});
