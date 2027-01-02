// @vitest-environment node
import { expect, it } from 'vitest';

import { createSeriesDataset } from '../../agent/src/binding';
import { briefSelection, resolveBrief } from '../../agent/src/brief';
import { BRIEF_SAMPLES } from '../../agent/src/brief-samples';
import { briefReply } from '../../agent/src/brief-transport';

const [orders, cashflow, delivery] = BRIEF_SAMPLES;
function table(values: number[], other = values) {
  const schema = {
    datasetId: 'v',
    version: '1',
    fields: [
      { id: 'time', name: '月份', type: 'time' },
      { id: 'a', name: '甲', type: 'number', unit: '件' },
      { id: 'b', name: '乙', type: 'number', unit: '件' },
    ],
  } as const;
  const dataset = createSeriesDataset(
    schema,
    values.map((a, i) => ({ time: 'T' + i, a, b: other[i] })),
  );
  const plan = { datasetId: 'v', version: '1', label: 'time', mark: 'line', series: ['a'], reading: 'change' };
  return { single: () => resolveBrief(dataset, plan), pair: () => resolveBrief(dataset, { ...plan, reading: 'gap', series: ['a', 'b'] }) };
}

it('首期不补零，单期选区能追溯到上期原值，刷选不改整图的结论', () => {
  const report = resolveBrief(orders.dataset, orders.initial);
  expect(report.companion.labels).toEqual(report.primary.view.chart.labels.slice(1));
  expect(report.companion.series[0].values).toEqual([42, -9, 54, -81, 49, 47, 58, -31, 10, 75, 32]);
  expect(report.highlights).toEqual([3]);
  expect(report.metrics.map((m) => m.value)).toEqual([428, 246, 3]);
  expect(report.detail).toContain('W07 回升至 284 单');
  expect(briefSelection(report, ['W01'])).toContain('没有上期');
  expect(briefSelection(report, ['W05'])).toBe('W04 → W05　188 − 269 = −81 单');
  expect(briefSelection(report, ['W03', 'W01', 'W99'])).toContain('选中 2 项');
  expect(briefSelection(report, ['W99'])).toBe('');
  expect(report.metrics[1].value).toBe(246);
});

it('副图只突出实际属于主图区间的变化，在平段上不标出虚构的变化', () => {
  for (const [reading, expected] of [
    ['swing', [3]],
    ['turn', [2, 3]],
    ['streak', [4, 5, 6]],
  ] as const) {
    const report = resolveBrief(orders.dataset, { ...orders.initial, reading });
    expect(report.highlights).toEqual(expected);
    expect(report.companion.labels.length).toBe(11);
  }
  const flat = table([0, 0, 0]).single();
  expect(flat.highlights).toEqual([]);
  expect(flat.note).toContain('持平');
  expect(table([0.1, 0.3, 0.1]).single().note).toContain('并列');
  expect(table([0.1, 0.3, 0.1]).single().companion.series[0].values).toEqual([0.2, -0.2]);
  expect(table([1, 4, 6, -2, 2]).single().detail).toContain('仍低于');
  expect(table([1, 4, 6, -2, 2, 6]).single().detail).toContain('追平');
});

it('反转指标保留原表行序，正负项与两列的计数互换，零值不变', () => {
  const report = resolveBrief(cashflow.dataset, cashflow.initial, cashflow.countUnit);
  expect(report.companion.series[0].values).toEqual([-16, 2, 0, -8, 12, 16, 26, 18]);
  expect(report.metrics.map((m) => [m.value, m.unit])).toEqual([
    [5, '个月'],
    [2, '个月'],
    [1, '个月'],
  ]);
  expect(report.highlights).toEqual([6]);
  expect(report.note).toContain('3 月');
  const reverse = resolveBrief(cashflow.dataset, { ...cashflow.initial, series: ['cost', 'income'] });
  expect(reverse.companion.series[0].values).toEqual([16, -2, 0, 8, -12, -16, -26, -18]);
  expect(reverse.metrics.map((m) => m.value)).toEqual([2, 5, 1]);
  expect(briefSelection(reverse, ['7 月'])).toContain('78 − 104 = −26 万元');
  expect(reverse.companion.labels).toEqual(report.companion.labels);
  expect(resolveBrief(delivery.dataset, delivery.initial).note).toContain('相差 182 件');
});

it('原数为负时不丢失方向，也能区分单行、等距与全部相等', () => {
  const item = table([-1.2], [-1]).pair();
  expect(briefSelection(item, ['T0'])).toContain('(-1.2) − (-1) = −0.2 件');
  expect(item.note).toContain('一项');
  expect(() => table([0]).single()).toThrow();
  expect(table([-1, 1], [1, -1]).pair().note).toContain('差距相同');
  expect(table([-4, 0, 2]).pair().note).toContain('都为零');
});

it('副图、计数、标注和行操作不允许由模型代填', () => {
  for (const extra of [{ reading: 'auto' }, { reading: 'range' }, { metrics: [] }, { note: '预填结论' }, { companion: { mark: 'bar' } }, { order: 'asc' }, { labels: [] }, { countUnit: '天' }, { version: 'old' }, { series: ['web', 'paid'], reading: 'gap' }]) {
    const plan = { ...orders.initial, ...extra };
    expect(() => briefReply({ plan }, orders.dataset.schema)).toThrow();
    expect(() => resolveBrief(orders.dataset, plan)).toThrow();
  }
  expect(() => resolveBrief(delivery.dataset, { ...delivery.initial, series: ['hours'], reading: 'change' })).toThrow();
});
