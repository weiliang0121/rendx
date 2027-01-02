// @vitest-environment node
import { expect, it } from 'vitest';

import { createSeriesDataset, resolveBinding } from '../../agent/src/binding';
import { resolveVisual, visualReply } from '../../agent/src/visual';

const dataset = createSeriesDataset(
  {
    datasetId: 'flow',
    version: '2',
    fields: [
      { id: 't', type: 'time', name: '日期' },
      { id: 'a', type: 'number', name: '入库变化', unit: '件' },
      { id: 'b', type: 'number', name: '出库变化', unit: '件' },
      { id: 'c', type: 'number', name: '货值', unit: '元' },
    ],
  },
  [
    { t: '周三', a: -7, b: 6, c: 3 },
    { t: '周一', a: 0, b: 8, c: 2 },
    { t: '周二', a: -7, b: 0, c: 1 },
  ],
);
const plan = { datasetId: 'flow', version: '2', label: 't', series: ['b', 'a'], mark: 'line' };

it('按绑定后的系列序号突出一列，不动原始行、数据和顺序，不自动推断重点', () => {
  const original = resolveBinding(dataset, plan);
  expect(resolveVisual(dataset, plan)).toEqual(original);
  for (const [point, index] of [
    ['none', undefined],
    ['first', 0],
    ['last', 2],
    ['min', 0],
    ['max', 1],
  ] as const) {
    const input = { ...plan, focus: { series: 'a', point } };
    const result = resolveVisual(dataset, input);
    expect(result.view).toEqual(original.view);
    expect(result.focus).toStrictEqual(index === undefined ? { series: 1 } : { series: 1, index });
    if (point === 'min') expect(result.caption).toContain('周三 · -7 件（并列，标出首个）');
    if (point === 'max') expect(result.caption).toContain('周一 · 0 件');
    if (point === 'last') expect(result.caption).toContain('周二 · -7 件');
    if (point === 'none') expect(result.caption).not.toContain('周三');
    expect(resolveVisual(dataset, { ...input, series: ['a', 'b'] }).focus?.series).toBe(0);
  }
});

it('只接受已选系列和点位规则，拒绝模型指定的数值、样式或数据操作', () => {
  const target = { series: 'a', point: 'last' };
  for (const focus of [null, [], {}, 'a', { ...target, series: 'c' }, { ...target, point: 'toString' }, { ...target, point: 'mean' }, { ...target, index: 1 }, { ...target, value: 53 }, { ...target, unit: '元' }, { ...target, css: {} }, { ...target, text: '错误结论' }]) {
    const input = { ...plan, focus };
    expect(() => visualReply({ plan: input }, dataset.schema)).toThrow();
    expect(() => resolveVisual(dataset, input)).toThrow();
  }
  for (const extra of [{ version: '1' }, { datasetId: 'other' }, { series: ['a', 'c'] }, { series: ['a', 'a'] }, { order: 'asc' }, { limit: 1 }, { rows: [] }]) {
    expect(() => resolveVisual(dataset, { ...plan, focus: target, ...extra })).toThrow();
  }
  expect(() => resolveBinding(dataset, { ...plan, focus: target })).toThrow();
  expect(() => visualReply({ plan, question: '改成柱状吗？' }, dataset.schema)).toThrow();
  expect(visualReply({ question: '请先准备已排序的表。' }, dataset.schema)).toEqual({ question: '请先准备已排序的表。' });
});
