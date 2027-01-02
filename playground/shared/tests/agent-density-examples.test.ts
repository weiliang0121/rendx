// @vitest-environment node
import { expect, it } from 'vitest';

import { ANNOTATION_SAMPLES, localWindow } from '../../agent/src/annotation-samples';
import { BRIEF_SAMPLES } from '../../agent/src/brief-samples';
import { DENSITY_SAMPLE, densityExamples } from '../../agent/src/density-examples';
import { resolvePresentation } from '../../agent/src/presentation';
import { examplesFor } from '../../agent/src/presentation-examples';

it('冷库温度沿用标注实验的原表、全表转折及前后五项窗口', () => {
  const { dataset, initial } = DENSITY_SAMPLE;
  const { datasetId, version } = dataset.schema;
  expect(initial).toEqual({ datasetId: 'annotation-dense', version: '1', label: 'label', series: ['v0'], mark: 'line', reading: 'turn' });
  const [{ plan }] = densityExamples(datasetId, version);
  expect(plan).toEqual({ ...initial, format: 'chart' });
  const result = resolvePresentation(dataset, plan);
  expect(result).toEqual(ANNOTATION_SAMPLES[0].result);
  if (result.format !== 'chart' || !result.focus) throw new Error('缺少转折位置。');
  expect(localWindow(result.chart, result.focus).chart.labels).toEqual(['10:50', '10:55', '11:00', '11:05', '11:10']);
});

it('七种问题使用同一列温度，分别读取末次值、原图、最高点、首尾、相邻变化和逐次增减', () => {
  const { dataset, countUnit } = DENSITY_SAMPLE;
  const examples = densityExamples(dataset.schema.datasetId, dataset.schema.version);
  expect(examples.map(({ title }) => title)).toEqual(['局部转折', '只看读数', '只画原图', '只标最高', '整体走势', '相邻变化', '逐次增减']);
  const [, latest, plain, max, change, swing, pair] = examples.map(({ plan }) => resolvePresentation(dataset, plan, countUnit));
  expect(latest).toMatchObject({ format: 'number', amount: { indices: [23], value: 4, unit: '℃' } });
  expect(plain).toMatchObject({ format: 'chart', chart: { mark: 'line' } });
  expect(plain).not.toHaveProperty('focus');
  expect(max).toMatchObject({ format: 'chart', focus: { index: 12 } });
  expect(change).toMatchObject({ format: 'chart', reading: 'change', focus: { index: 23, reference: { index: 0 } } });
  expect(swing).toMatchObject({ format: 'chart', reading: 'swing', focus: { index: 13, reference: { index: 12 } } });
  expect(pair).toMatchObject({ format: 'pair', brief: { offset: 1 } });
});

it.each(BRIEF_SAMPLES)('$title 保留已有预设，只为每周订单追加连续区间', ({ dataset }) => {
  const { datasetId, version } = dataset.schema;
  const original = examplesFor(datasetId, version);
  const examples = densityExamples(datasetId, version);
  expect(examples.slice(0, original.length)).toEqual(original);
  const extra = examples.slice(original.length);
  expect(extra.map(({ plan }) => plan.reading)).toEqual(datasetId === 'orders-weekly' ? ['streak'] : []);
  for (const { plan } of extra) expect(resolvePresentation(dataset, plan)).toMatchObject({ format: 'chart', reading: 'streak' });
});
