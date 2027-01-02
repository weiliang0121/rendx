// @vitest-environment node

import { expect, it } from 'vitest';

import { dataset } from '../../../bench/agent-visualization/catalog';
import { transforms } from '../../../bench/agent-visualization/transforms';
import { readRequest, resolveChart } from '../../agent/src/resolve-chart';
import { resolveTransform } from '../../agent/src/transform';

import type { ChatMessage } from '../../agent/src/protocol';

it('冻结独立变换题的场景、轮次和判分指纹', () => {
  expect(dataset('transforms')).toMatchObject({ version: 1, hash: '028093ad521ccebd0a48cd2c3fd7e7dc2c8cddd2e4231e818c3937d8d9f41327' });
  expect(transforms).toHaveLength(12);
  expect(new Set(transforms.map(({ id }) => id)).size).toBe(12);
  expect(transforms.filter(({ turns }) => turns.length === 1)).toHaveLength(10);
  expect(transforms.filter(({ turns }) => turns.length === 2)).toHaveLength(2);
  const queries = transforms.flatMap(({ turns }) => turns.map(({ transform }) => transform));
  expect(
    queries
      .map((query) => query?.aggregate)
      .filter(Boolean)
      .sort(),
  ).toEqual(['max', 'mean', 'min', 'sum']);
  expect(
    queries
      .map((query) => query?.change)
      .filter(Boolean)
      .sort(),
  ).toEqual(['previous', 'previous', 'year', 'year']);
});

it.each(transforms)('$id 普通绘图与变换两条路径分别延续自己的上下文，均须符合独立答案', ({ id, initial, turns }) => {
  expect(id).toMatch(/^transform-/);
  for (const useTransform of [false, true]) {
    const messages: ChatMessage[] = [];
    let view = structuredClone(initial);
    for (const turn of turns) {
      if (turn.tool !== 'draw_chart' || !turn.transform || view?.source !== 'custom') throw new Error(id);
      messages.push({ role: 'user', content: turn.question });
      const request = readRequest({ messages, view });
      expect(request.view).toEqual(view);
      expect(turn.args).toMatchObject({ source: 'custom', scope: 'all' });
      expect(turn.check(view)).not.toBeNull();
      if (turn.transform.scope === 'selection') {
        expect(view.selection.length).toBeGreaterThan(1);
        expect(view.selection.length).toBeLessThan(view.chart.labels.length);
      }
      const result = useTransform ? resolveTransform(turn.transform, request.view) : resolveChart(turn.args, view);
      expect(turn.check(result.view)).toBeNull();
      messages.push({ role: 'assistant', content: result.caption });
      view = result.view;
    }
  }
});

it.each(transforms)('$id 拒绝错数、数据错位、错图形和残留选区，允许另拟标题', ({ id, turns }) => {
  for (const turn of turns) {
    if (turn.tool !== 'draw_chart') throw new Error(id);
    const { view } = resolveChart(structuredClone(turn.args));
    const { chart } = view;
    chart.title = '业务月报';
    expect(turn.check(view)).toBeNull();
    expect(turn.check({ ...view, selection: chart.labels.slice(0, 1) })).toBe('selection');
    expect(turn.check({ ...view, chart: { ...chart, mark: 'area' } })).toBe('mark');
    expect(turn.check({ ...view, chart: { ...chart, unit: '' } })).toBe('unit');
    expect(turn.check({ ...view, chart: { ...chart, labels: chart.labels.slice(1) } })).toBe('labels');
    const reordered = structuredClone(view);
    reordered.chart.labels.reverse();
    for (const row of reordered.chart.series) row.values.reverse();
    expect(turn.check(reordered)).toBe('order');
    if (chart.series.length > 1) expect(turn.check({ ...view, chart: { ...chart, series: [...chart.series].reverse() } })).toBe('series');
    chart.series[0].name += '（更名）';
    expect(turn.check(view)).toBe('series');
    const changed = resolveChart(structuredClone(turn.args)).view;
    changed.chart.series.at(-1)!.values[0] += 0.01;
    expect(turn.check(changed)).toBe('values');
  }
});
