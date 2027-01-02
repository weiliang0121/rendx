// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { analysisReply, requestAnalysis } from '../../agent/src/analysis-transport';
import { requestBinding } from '../../agent/src/binding-transport';
import { requestBrief } from '../../agent/src/brief-transport';
import { compositionReply, requestComposition } from '../../agent/src/composition-transport';
import { requestHourly } from '../../agent/src/hourly-transport';
import { requestInsight } from '../../agent/src/insight';
import { requestPresentation } from '../../agent/src/presentation-transport';
import { API_PATH, ChartActionError } from '../../agent/src/protocol';
import { relationReply, requestRelation } from '../../agent/src/relation-transport';
import { requestVisual } from '../../agent/src/visual';

import type { RelationSchema } from '../../agent/src/relation-transport';

const schema = {
  datasetId: 'orders',
  version: '1',
  fields: [
    { id: 'week', name: '周次', type: 'time' },
    { id: 'orders', name: '订单', type: 'number' },
  ],
} as const;
const table = { fields: ['甲', '乙'], count: 3 };
const analysis = { ...table, composition: true };
const relation: RelationSchema = {
  fields: [
    { id: 'f2', name: '甲', type: 'number' },
    { id: 'f3', name: '乙', type: 'number' },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  ['binding', requestBinding],
  ['visual', requestVisual],
  ['insight', requestInsight],
  ['brief', requestBrief],
  ['presentation', requestPresentation],
] as const)('%s 复用绑定请求，只发送字段说明和本轮问题，澄清不携带模型元数据', async (path, ask) => {
  const send = vi.fn().mockResolvedValue(Response.json({ question: ' 哪一列？ ', model: 'test', usage: { total: 10 } }));
  vi.stubGlobal('fetch', send);
  const { signal } = new AbortController();
  const source = { ...schema, rows: [[1, 2]], notes: '仅限宿主' };
  await expect(ask(source, ' 画趋势 ', signal)).resolves.toStrictEqual({ question: '哪一列？' });
  expect(send).toHaveBeenCalledExactlyOnceWith(API_PATH + '/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify({ schema, question: '画趋势' }) });
});

it.each([
  { name: '字段绑定', ask: (signal: AbortSignal) => requestBinding(schema, '画趋势', signal), fallback: '无法获取字段绑定，请重试。' },
  { name: '小时箱线图', ask: (signal: AbortSignal) => requestHourly('概览', { day: 'all', intent: 'overview' }, signal), fallback: '无法读取冷库温度问题，请重试。' },
  { name: '读表分析', ask: (signal: AbortSignal) => requestAnalysis(analysis, { reading: 'box', focus: 0, start: 0, end: 2 }, '看分布', signal), fallback: '读图请求失败，请稍后重试。' },
  { name: '构成', ask: (signal: AbortSignal) => requestComposition(table, { reading: 'shift', focus: 0, from: 0, to: 2 }, '看构成', signal), fallback: '构成解读请求失败，请稍后重试。' },
  { name: '散点图', ask: (signal: AbortSignal) => requestRelation(relation, { x: 'f2', y: 'f3', reading: 'overall' }, '看关系', signal), fallback: '无法选择散点图字段，请重试。' },
])('$name 在发送前和解析后检查取消信号，服务未返回错误文案时保留本接口的提示', async ({ ask, fallback }) => {
  const controller = new AbortController();
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ message: 503 }, { status: 503 }))
    .mockResolvedValueOnce({
      ok: false,
      async json() {
        controller.abort();
        return { message: '迟到的回复' };
      },
    });
  vi.stubGlobal('fetch', send);
  await expect(ask(controller.signal)).rejects.toThrow(fallback);
  await expect(ask(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  await expect(ask(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(send).toHaveBeenCalledTimes(2);
});

it('导入表格的三种回复拒绝访问器、继承字段及不可枚举的附带数据', () => {
  const getter = vi.fn(() => '哪一列？');
  const reply = { question: '哪一列？' };
  for (const input of [Object.defineProperty({}, 'question', { get: getter }), Object.create(reply), Object.defineProperty({ ...reply }, 'rows', { value: [] }), { ...reply, [Symbol('rows')]: [] }]) {
    expect(() => analysisReply(input, analysis)).toThrow(ChartActionError);
    expect(() => compositionReply(input, table)).toThrow(ChartActionError);
    expect(() => relationReply(input, relation)).toThrow(ChartActionError);
  }
  expect(getter).not.toHaveBeenCalled();
});
