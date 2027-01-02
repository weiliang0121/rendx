// @vitest-environment node
import { expect, it } from 'vitest';

import { createSeriesDataset } from '../../agent/src/binding';
import { BRIEF_SAMPLES } from '../../agent/src/brief-samples';
import { resolvePresentation } from '../../agent/src/presentation';
import { examplesFor } from '../../agent/src/presentation-examples';

import type { PresentationPlan } from '../../agent/src/presentation-transport';

function source(a: number[], b = a) {
  const schema = {
    datasetId: 'D',
    version: 'v1',
    fields: [
      { id: 'time', name: '周次', type: 'time' },
      { id: 'a', name: '收入', type: 'number', unit: '元' },
      { id: 'b', name: '支出', type: 'number', unit: '元' },
    ],
  } as const;
  const dataset = createSeriesDataset(
    schema,
    a.map((v, i) => ({ time: 'T' + i, a: v, b: b[i] })),
  );
  return (reading: PresentationPlan['reading'], format: PresentationPlan['format'] = 'number', series = reading === 'gap' ? ['a', 'b'] : ['a']) => resolvePresentation(dataset, { datasetId: 'D', version: 'v1', label: 'time', series, reading, format, mark: format === 'number' ? 'none' : 'line' });
}

it('一个读数只带单位和依据，局部起伏不会替代首尾净变化', () => {
  const read = source([0.3, -0.2, 0.1, 0.3]);
  expect(read('change')).toMatchObject({ format: 'number', amount: { value: 0, unit: '元', signed: true, indices: [0, 3] } });
  expect(read('swing')).toMatchObject({ detail: expect.stringContaining('(-0.2) − 0.3'), amount: { value: -0.5, indices: [0, 1] } });
  expect(read('range')).toMatchObject({ amount: { value: 0.5, signed: false, indices: [1, 0] } });
  expect(read('max')).toMatchObject({ detail: expect.stringContaining('2 项并列'), amount: { value: 0.3, indices: [0, 3] } });
  expect(read('max', 'chart')).toMatchObject({ detail: expect.stringContaining('标出首次'), focus: { series: 0, index: 0 } });
  expect(read('plain', 'chart')).not.toHaveProperty('focus');
});

it('一行能读末期或同行差，平段不虚构两处极值或连续上升', () => {
  const single = source([-0.3], [-0.1]);
  expect(single('latest')).toMatchObject({ amount: { value: -0.3, indices: [0] } });
  expect(single('gap')).toMatchObject({ amount: { value: -0.2, indices: [0] } });
  for (const reading of ['range', 'change', 'swing'] as const) expect(() => single(reading)).toThrow();
  const flat = source([4, 4, 4]);
  expect(flat('range')).toMatchObject({ detail: '各项均为 4 元', amount: { value: 0, indices: [0, 2] } });
  expect(flat('streak', 'chart').detail).toContain('没有连续');
  expect(flat('turn', 'pair').detail).toContain('未找到');
});

it('双列绝对差最大处保留用户的差额方向，并列时给出原表第一项', () => {
  const read = source([0.1, 0.3, 0.9], [0.3, 0.1, 0.8]);
  expect(read('gap')).toMatchObject({ detail: expect.stringContaining('并列'), amount: { value: -0.2, indices: [0] } });
  expect(read('gap', 'number', ['b', 'a'])).toMatchObject({ amount: { value: 0.2, indices: [0] } });
  expect(read('gap', 'chart')).toMatchObject({ focus: { series: 0, index: 0, reference: { series: 1, index: 0 } } });
  expect(read('gap', 'pair')).toMatchObject({ brief: { highlights: [0], companion: { series: [{ values: [-0.2, 0.2, 0.1] }] } } });
});

it('每个预设读数都可按相同字段展开，原表中作为依据的值与图上重点一致', () => {
  for (const { dataset, countUnit } of BRIEF_SAMPLES) {
    const { datasetId, version } = dataset.schema;
    const seen = new Set<string>();
    for (const { plan } of examplesFor(datasetId, version)) {
      const answer = resolvePresentation(dataset, plan, countUnit);
      seen.add(answer.format);
      if (answer.format !== 'number') continue;
      const chart = resolvePresentation(dataset, { ...plan, format: 'chart', mark: 'bar' });
      if (chart.format !== 'chart') throw new Error('未展开单图');
      expect(answer.amount.indices).toContain(chart.focus?.index);
      if (chart.focus?.reference) expect(answer.amount.indices).toContain(chart.focus.reference.index);
      expect(chart.chart.unit).toBe(answer.amount.unit);
      expect(answer).not.toHaveProperty('chart');
    }
    expect(seen).toEqual(new Set(['number', 'chart', 'pair']));
  }
});

it('逐行高于与最大差距分别计算，反转系列改变方向，不丢行，不把相等或负数误算', () => {
  const read = source([0.3, -7, 1, -0.1, 2], [0.2, 5, 1, -0.2, 1]);
  for (const [series, expected] of [
    [
      ['a', 'b'],
      [0, 3, 4],
    ],
    [['b', 'a'], [1]],
  ] as const) {
    const result = read('higher', 'pair', [...series]);
    if (result.format !== 'pair') throw new Error('缺少逐项差额');
    expect(result.brief.highlights).toEqual(expected);
    expect(result.focus).toEqual({ series: 0, comparison: 'higher' });
    expect(result.chart.labels).toEqual(['T0', 'T1', 'T2', 'T3', 'T4']);
    expect(result.brief.metrics.map((m) => m.value)).toEqual([expected.length, 4 - expected.length, 1]);
    expect(result.detail).toContain('1 项持平');
    expect(result.detail).not.toContain('T2');
    expect(result.detail).toContain(expected.map((i) => 'T' + i).join('、'));
    expect(result.detail).not.toContain('最大');
    expect(read('gap', 'pair', [...series])).toMatchObject({ brief: { highlights: [1] } });
  }
  expect(read('higher', 'pair', ['a', 'b'])).toMatchObject({ brief: { companion: { series: [{ values: [0.1, -12, 0, 0.1, 1] }] } } });
  expect(() => read('higher', 'chart', ['a'])).toThrow();
  expect(() => read('higher', 'number', ['a', 'b'])).toThrow();
  expect(source([2, 1], [2, 3])('higher', 'pair', ['a', 'b'])).toMatchObject({ detail: expect.stringContaining('没有符合条件'), brief: { highlights: [] } });
});
