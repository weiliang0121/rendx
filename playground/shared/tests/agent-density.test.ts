// @vitest-environment node
import { expect, it } from 'vitest';

import { createSeriesDataset } from '../../agent/src/binding';
import { densityScene, resolveDensity } from '../../agent/src/density';
import { resolvePresentation } from '../../agent/src/presentation';

import type { PresentationPlan } from '../../agent/src/presentation-transport';

function question(values: number[], reading: PresentationPlan['reading'] = 'turn', mark: 'line' | 'bar' = 'line') {
  const datasetId = 'observations',
    version = '1';
  const dataset = createSeriesDataset(
    {
      datasetId,
      version,
      fields: [
        { id: 'day', name: '日期', type: 'time' },
        { id: 'v', name: '温度', type: 'number', unit: '℃' },
      ],
    },
    values.map((v, i) => ({ day: i + 1 + ' 日', v })),
  );
  return resolvePresentation(dataset, { datasetId, version, label: 'day', series: ['v'], mark, format: 'chart', reading });
}

it('宽图中较小的一侧也能触发局部放大，纵轴缩放仅用于折线，主图数据与焦点不变', () => {
  const values = [96, 97, 100, 57, 56, 55, 51];
  const result = question(values);
  const original = structuredClone(result);
  const { decision, zoom } = densityScene(result, 'adaptive', 1200);
  expect(decision).toMatchObject({ labels: ['point'], lens: true });
  expect(zoom!.chart.series[0].values).toEqual(values.slice(0, 5));
  expect(zoom!.title).toContain('纵轴按局部数值缩放');
  expect(result).toEqual(original);
  const bars = question(values, 'turn', 'bar');
  expect(resolveDensity(bars, 'adaptive', 1200).lens).toBe(false);
  expect(densityScene(bars, 'adaptive', 280).zoom!.title).toContain('保留零基线');
  expect(resolveDensity(question(values.slice(0, 5)), 'expanded', 280).lens).toBe(false);
});

it('相邻变化全为零时不放大，要求找不到的连续段时按实际首尾比较给出证据', () => {
  const level = question([3, 3, 3, 3, 3, 3], 'swing');
  for (const mode of ['compact', 'adaptive', 'expanded'] as const) expect(densityScene(level, mode, 260).zoom).toBeUndefined();
  const fallback = question([0, 1, 0, 0, 1, 0], 'streak');
  expect(fallback.detail).toContain('没有连续两次同向变化');
  const scene = densityScene(fallback, 'adaptive', 640);
  expect(scene.decision).toMatchObject({ steps: true, lens: false, labels: ['point', 'reference'] });
  expect(scene.focus).toEqual({ series: 0, index: 5, reference: { series: 0, index: 0 }, comparison: 'change' });
});

it('图宽只控制辅助标记，收起逐期符号后仍保留首尾和升降统计', () => {
  const result = question([2, 1, 2, 3, 4, 5, 5, 6, 7, 8, 9, 10], 'change');
  expect(result.detail).toContain('1 次持平');
  expect(resolveDensity(result, 'adaptive', 247)).toMatchObject({ steps: false, labels: ['point', 'reference'] });
  expect(resolveDensity(result, 'adaptive', 248)).toMatchObject({ steps: true, labels: ['point', 'reference'] });
  expect(resolveDensity(result, 'expanded', 247).steps).toBe(true);
});

it('并列最高点保留并列说明，切换详略不会改选另一个点或加进别的统计', () => {
  const result = question([9, 7, 9, 3, 5, 4], 'max');
  expect(result.detail).toContain('2 项并列');
  for (const mode of ['compact', 'adaptive', 'expanded'] as const) {
    const scene = densityScene(result, mode, 260);
    expect(scene.focus).toEqual({ series: 0, index: 0 });
    expect(scene.decision).toMatchObject({ labels: mode === 'compact' ? [] : ['point'], steps: false, lens: false });
  }
});
