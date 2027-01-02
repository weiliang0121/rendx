// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { createSeriesDataset } from '../../agent/src/binding';
import { BINDING_SAMPLES } from '../../agent/src/binding-samples';
import { insightReply, resolveInsight, withGoal } from '../../agent/src/insight';
import { timeline } from '../../agent/src/insight-timeline';

import type { InsightPlan } from '../../agent/src/insight';

const schema = {
  datasetId: 'events',
  version: '1',
  fields: [
    { id: 't', type: 'time', name: '期次' },
    { id: 's', type: 'category', name: '来源' },
    { id: 'n', type: 'number', name: '净额', unit: '元' },
  ],
} as const;
const plan: InsightPlan = { datasetId: 'events', version: '1', series: ['n'], label: 't', mark: 'line', reading: 'turn' };
function read(values: number[], reading: InsightPlan['reading'] = 'turn') {
  const data = createSeriesDataset(
    schema,
    values.map((n, i) => ({ t: 'D' + (10 + i), s: 'S' + i, n })),
  );
  return resolveInsight(data, { ...plan, reading });
}

describe('时间序列的解读顺序', () => {
  it('同一段变化只推荐一次，保留全程与随后连续上涨的区间', () => {
    const orders = BINDING_SAMPLES[0];
    const turn = resolveInsight(orders.dataset, { ...orders.initial, series: ['web'], reading: 'turn' });
    expect(turn.steps).toEqual([
      { reading: 'change', title: '全程变化', period: 'W01 – W12' },
      { reading: 'turn', title: '由升转降', period: 'W03 – W05' },
      { reading: 'streak', title: '连续上升', period: 'W05 – W08' },
    ]);
    expect(turn.focus).toMatchObject({ index: 3, reference: { index: 2 }, span: { from: 2, to: 4 } });
    expect(turn.insight.detail).toContain('增加 54 单，到 W05 又减少 81 单');
    const streak = resolveInsight(orders.dataset, { ...orders.initial, series: ['web'], reading: 'streak' });
    expect(streak.insight).toMatchObject({ kind: 'streak', delta: 154, base: 188, value: 342 });
    expect(streak.insight.detail).toContain('W09 到 W12 连续上升 3 次，并列最长');
    expect(streak.view.chart).toEqual(turn.view.chart);
    expect(read([4, 2, 1, 0]).steps.map((step) => step.reading)).toEqual(['change']);
    expect(read([3, 3, 4, 4, 18, 18]).steps.map((step) => step.reading)).toEqual(['change', 'swing']);
  });

  it('按较小一侧比较峰谷，十进制同分取最早。一次跳升后持平不算转折', () => {
    const peak = read([0, 100, 99, 99, 90, 99]);
    expect(peak.focus.span).toEqual({ from: 3, to: 5 });
    expect(peak.insight).toMatchObject({ kind: 'turn', delta: -9, headline: 'D14，净额由降转升' });
    const tied = read([0.3, 0.2, 0.3, 0.1, 0.2]);
    expect(tied.focus.index).toBe(1);
    expect(tied.insight.detail).toContain('并列');
    for (const values of [
      [0, 0],
      [4, 5, 5, 2],
      [3, 2, 1],
    ]) {
      const fallback = read(values);
      expect(fallback.insight.kind).toBe('change');
      expect(fallback.focus.span).toBeUndefined();
      expect(fallback.insight.detail).toContain('未找到');
    }
  });

  it('连续走势按相邻变化的次数判定，遇到持平或反向即中断', () => {
    const both = read([1, 2, 3, 3, 1, -1], 'streak');
    expect(both.focus.span).toEqual({ from: 0, to: 2 });
    expect(both.insight.detail).toContain('D13 到 D15 连续下降 2 次，并列最长');
    const longest = read([1, 2, 3, 0, -1, -2], 'streak');
    expect(longest.focus.span).toEqual({ from: 2, to: 5 });
    expect(longest.insight.detail).not.toContain('并列');
    const none = read([1, 3, 2, 2, 3], 'streak');
    expect(none.focus.span).toBeUndefined();
    expect(none.insight.detail).toContain('没有连续两次同向变化');
  });

  it('枚举短序列，用所有有效区间对照扫描结果', () => {
    const labels = ['T6', 'T5', 'T4', 'T3', 'T2', 'T1'];
    for (let code = 0; code < 3 ** labels.length; code++) {
      const values = labels.map((_, i) => (Math.floor(code / 3 ** i) % 3) - 1);
      const actual = timeline({ title: 'test', mark: 'line', unit: '', labels, series: [{ name: '变化', values }] });
      const turns = values
        .map((v, i) => ({ index: i, strength: Math.max(Math.min(v - values[i - 1], v - values[i + 1]), Math.min(values[i - 1] - v, values[i + 1] - v)) }))
        .filter((e) => e.strength > 0)
        .sort((a, b) => b.strength - a.strength);
      expect(actual.turn?.index).toBe(turns[0]?.index);
      const runs = values
        .flatMap((_, from) => values.map((_, to) => ({ from, to, length: to - from })))
        .filter(({ from, to, length }) => {
          const part = values.slice(from, to + 1);
          return length >= 2 && [1, -1].some((sign) => part.slice(1).every((n, i) => (n - part[i]) * sign > 0));
        })
        .sort((a, b) => b.length - a.length);
      expect(actual.streak?.from).toBe(runs[0]?.from);
      expect(actual.streak?.index).toBe(runs[0]?.to);
      if (runs[0]) expect(actual.streak!.tied).toBe(runs[0].length === runs[1]?.length);
    }
  });
});

it('目标与末期作比较，等值计入次数，目标不是数据行，也不接受模型设置', () => {
  const figure = read([0.2, -0.1, 0.5, 0.3]);
  const goal = withGoal(figure, 0.2);
  expect(goal.view).toBe(figure.view);
  expect(goal.focus).toMatchObject({ series: 0, index: 3, goal: 0.2 });
  expect(goal.focus.reference).toBeUndefined();
  expect(goal.insight.delta).toBe(0.1);
  expect(goal.insight.detail).toContain('4 期中有 3 期达到或超过目标，首次出现在 D10');
  expect(withGoal(figure, 0.3).insight.headline).toContain('刚好达到目标');
  expect(withGoal(figure, 9).insight.detail).toContain('均未达到');
  expect(withGoal(figure, -1).insight.delta).toBe(1.3);
  for (const invalid of [NaN, Infinity, -1e20]) expect(() => withGoal(figure, invalid)).toThrow();
  for (const extra of [{ goal: 0.2 }, { reading: 'goal' }, { reading: 'streak', label: 's' }, { label: 's' }, { span: { from: 1, to: 3 } }]) expect(() => insightReply({ plan: { ...plan, ...extra } }, schema)).toThrow();
  const [a, b] = BINDING_SAMPLES;
  expect(() => withGoal(resolveInsight(a.dataset, { ...a.initial, reading: 'gap' }), 100)).toThrow();
  expect(() => withGoal(resolveInsight(b.dataset, { ...b.initial, series: ['hours'], reading: 'range' }), 24)).toThrow();
});
