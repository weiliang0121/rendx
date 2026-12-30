// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { tryParse } from '../src/spec/input';
import { chartPatchSchema, patchRequest } from '../src/spec/patch';
import { chartRequestSchema } from '../src/spec/request';
import { freeze } from '../src/spec/schema';

import type { ChartPatch } from '../src/spec/patch';
import type { ChartRequest } from '../src/spec/request';

const request = freeze({
  data: [
    { id: 1, value: 2, meta: { first: true } },
    { id: '1', value: 3 },
    { id: '', value: 4 },
  ],
  key: 'id',
  channels: { x: 'id', y: 'value' },
  mark: 'bar',
  theme: { base: 'dark', grid: 'red' },
} satisfies ChartRequest);

function expectPath(input: unknown, path: string, previous: ChartRequest = request) {
  expect(tryParse(() => patchRequest(previous, input))).toMatchObject({ success: false, error: { path } });
}

describe('ChartPatch', () => {
  it('结构约束可独立序列化，复用并冻结请求定义', () => {
    const schema = JSON.parse(JSON.stringify(chartPatchSchema));
    expect(schema.required).toEqual([]);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.channels.$ref).toBe('#/$defs/channels');
    expect(schema.$defs.channels).toEqual(chartRequestSchema.$defs.channels);
    expect(Object.isFrozen(chartPatchSchema.properties.mark.anyOf)).toBe(true);
    expect(Object.isFrozen(chartPatchSchema.properties.remove.items)).toBe(true);
  });

  it('整体替换声明并保留未编辑的引用，显式 null 删除可选字段', () => {
    const changes = {
      transform: [{ type: 'limit', count: 1 }],
      plot: 'auto',
      mark: { type: 'line', options: { stroke: 'red' } },
      theme: { base: 'light' },
      guides: [{ type: 'axis', axis: 'x' }],
      coord: { type: 'polar' },
      facet: { field: 'id', columns: 2 },
      series: 'x',
      window: { pad: 1 },
      clip: false,
    } satisfies ChartPatch;
    const next = patchRequest(request, JSON.stringify(changes));
    expect(next).toEqual({ ...request, ...changes });
    expect(next.data).toBe(request.data);
    expect(next.channels).toBe(request.channels);
    const clear = Object.fromEntries(Object.keys(changes).map((key) => [key, null]));
    expect(patchRequest(next, clear)).toStrictEqual({ data: request.data, channels: request.channels, key: request.key });
    expect(patchRequest({ ...request, window: null }, {})).toHaveProperty('window', null);
    const channels = { y: 'price' };
    const replacement = patchRequest(request, { data: { dataset: 'new' }, channels, plot: { width: 200, height: 100 } });
    expect(replacement.data).toEqual({ dataset: 'new' });
    expect(replacement.channels).toEqual(channels);
    expect(replacement.channels).not.toBe(channels);
    expect(patchRequest(replacement, { data: [] }).data).toEqual([]);
  });

  it('mark 与 children 自动切换，同时设置两个非空值报错', () => {
    const children = [{ type: 'area' }, { type: 'line' }];
    const layered = patchRequest(request, { children });
    expect(layered).not.toHaveProperty('mark');
    expect(patchRequest(request, { mark: null, children })).toEqual(layered);
    expect(patchRequest(layered, { mark: 'bar' })).toStrictEqual(request);
    expect(patchRequest(layered, { children: null, mark: 'bar' })).toStrictEqual(request);
    expect(patchRequest(layered, { children: null })).not.toHaveProperty('children');
    expectPath({ mark: 'bar', children }, 'children');
  });

  it('按原始键合并一层，未编辑行与字段共享，追加顺序稳定且不持有外部引用', () => {
    const patch = {
      remove: ['1'],
      upsert: [
        { id: 7, value: 8 },
        { id: 1, value: null },
        { id: 6, value: 9 },
      ],
    } satisfies ChartPatch;
    const { data } = patchRequest(request, patch);
    if ('dataset' in data) throw new Error('expected inline data');
    expect(data).toEqual([{ ...request.data[0], value: null }, request.data[2], patch.upsert[0], patch.upsert[2]]);
    expect(data[0].meta).toBe(request.data[0].meta);
    expect(data[1]).toBe(request.data[2]);
    expect(data[2]).not.toBe(patch.upsert[0]);
    expect(request.data[0].value).toBe(2);
    expect(patchRequest(request, { upsert: [{ id: 1, meta: { new: true } }] }).data).toEqual([{ ...request.data[0], meta: { new: true } }, ...request.data.slice(1)]);
    expect(patchRequest(request, { upsert: [{ id: 1, value: 2 }] }).data).toBe(request.data);
    expect(patchRequest(request, { remove: [1, '1', ''] }).data).toEqual([]);
  });

  it('行编辑必须使用内联数据及有效、唯一的原始键', () => {
    expectPath({ upsert: [] }, 'key', { data: [], channels: {} });
    expectPath({ remove: [1] }, 'data', { ...request, data: { dataset: 'host' } });
    expectPath({ upsert: [{ id: 1 }] }, 'data[0].id', { ...request, data: [{}] });
    expectPath({ remove: [1] }, 'data[1].id', { ...request, data: [{ id: 1 }, { id: 1 }] });
    expectPath({ data: [], upsert: [] }, 'data');
    expectPath({ data: { dataset: 'new' }, remove: [] }, 'data');
    expectPath({ upsert: [{}] }, 'upsert[0].id');
    expectPath({ upsert: [{ id: false }] }, 'upsert[0].id');
    expectPath({ upsert: [{ id: 1 }, { id: 1 }] }, 'upsert[1].id');
    expectPath({ upsert: [{ id: 1 }], remove: [1] }, 'remove[0]');
    expectPath({ remove: [1, 1] }, 'remove[1]');
    expectPath({ remove: [2] }, 'remove[0]');
    expectPath({ remove: [null] }, 'remove[0]');
  });

  it('拒绝不支持的字段和不安全输入，不触发 getter', () => {
    for (const field of ['key', 'id', 'tooltip', 'brush', 'accessibility', 'transition', 'warnings', 'performance', 'other']) expectPath({ [field]: null }, field);
    expectPath('{', '$');
    expectPath({ data: null }, 'data');
    expectPath({ channels: null }, 'channels');
    expectPath({ mark: { type: 'point', options: { r: -1 } } }, 'mark.options.r');
    expectPath({ transform: [{ type: 'limit', count: -1 }] }, 'transform[0].count');
    expectPath({ children: [] }, 'children');
    expectPath({ window: { pad: -1 } }, 'window.pad');
    expectPath({ upsert: [{ id: 1, value: Infinity }] }, 'upsert[0].value');
    expectPath('{"upsert":[{"id":1,"nested":{"__proto__":{}}}]}', 'upsert[0].nested.__proto__');
    const get = vi.fn();
    expectPath(Object.defineProperty({}, 'mark', { enumerable: true, get }), 'mark');
    expectPath({ upsert: [Object.defineProperty({}, 'id', { enumerable: true, get })] }, 'upsert[0].id');
    expect(get).not.toHaveBeenCalled();
  });
});
