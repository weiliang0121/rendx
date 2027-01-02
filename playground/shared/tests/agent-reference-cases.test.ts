// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { dataset } from '../../../bench/agent-visualization/catalog';
import { references } from '../../../bench/agent-visualization/references';
import { readRequest, resolveChart } from '../../agent/src/resolve-chart';
import { resolveTransform } from '../../agent/src/transform';

import type { ChatMessage } from '../../agent/src/protocol';

describe('分类和系列引用专项', () => {
  it('冻结十二个场景、两次连续追问和判分指纹', () => {
    expect(dataset('references')).toMatchObject({
      version: 1,
      hash: '197ac96afd6b69fa67cd04a5c246519cd2a3822257607e3f59e9ca85b4334a8f',
      cases: references.map(({ id, turns }) => ({ id, turns: turns.length })),
    });
    expect(references).toHaveLength(12);
    expect(new Set(references.map(({ id }) => id)).size).toBe(12);
    expect(references.filter(({ turns }) => turns.length === 1)).toHaveLength(10);
    expect(references.filter(({ turns }) => turns.length === 2)).toHaveLength(2);
  });

  it.each(references)('$id 以本轮主图执行变换，与手写结果逐项核对', ({ initial, turns }) => {
    expect(initial?.source).toBe('custom');
    const messages: ChatMessage[] = [];
    let view = initial;
    for (const turn of turns) {
      if (turn.tool !== 'draw_chart' || !turn.transform) throw new Error('题目缺少变换计划');
      messages.push({ role: 'user', content: turn.question });
      const request = readRequest({ messages, view, transform: true });
      const result = resolveTransform(turn.transform, request.view);
      expect(turn.check(result.view)).toBeNull();
      expect(result.view).toEqual(resolveChart(turn.args).view);
      messages.push({ role: 'assistant', content: result.caption });
      view = result.view;
    }
  });

  it.each(references)('$id 严格保留原名、顺序、单位和数值，标题可自拟', ({ turns }) => {
    for (const turn of turns) {
      if (turn.tool !== 'draw_chart') throw new Error('期望数值图');
      const { view } = resolveChart(structuredClone(turn.args));
      const { chart } = view;
      chart.title = '自拟标题';
      expect(turn.check(view)).toBeNull();
      expect(turn.check({ ...view, selection: [chart.labels[0]] })).toBe('selection');
      expect(turn.check({ ...view, chart: { ...chart, unit: '' } })).toBe('unit');
      expect(turn.check({ ...view, chart: { ...chart, mark: 'area' } })).toBe('mark');
      const reordered = structuredClone(view);
      reordered.chart.labels.reverse();
      for (const row of reordered.chart.series) row.values.reverse();
      expect(turn.check(reordered)).toBe('order');
      if (chart.series.length > 1) expect(turn.check({ ...view, chart: { ...chart, series: [...chart.series].reverse() } })).toBe('series');
      chart.labels[0] += ' ';
      expect(turn.check(view)).toBe('labels');
      chart.labels[0] = chart.labels[0].slice(0, -1);
      chart.series[0].name += ' ';
      expect(turn.check(view)).toBe('series');
      chart.series[0].name = chart.series[0].name.slice(0, -1);
      chart.series[0].values[0]++;
      expect(turn.check(view)).toBe('values');
    }
  });
});
