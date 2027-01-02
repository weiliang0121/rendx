// @vitest-environment node
import { expect, it } from 'vitest';

import { decisionCharts } from '../../../bench/agent-visualization/decision-charts';
import { readRequest, resolveChart } from '../../agent/src/resolve-chart';

function sample(name: string) {
  const scenario = decisionCharts.find(({ id }) => id === 'decision-' + name);
  const turn = scenario?.turns[0];
  if (!scenario || turn?.tool !== 'draw_chart') throw new Error('缺少数值图题目 ' + name);
  const { view: initial } = readRequest({ messages: [{ role: 'user', content: turn.question }], view: scenario.initial });
  if (initial?.source === 'diagram') throw new Error('数值图上下文有误');
  const { view } = resolveChart(structuredClone(turn.args), initial);
  return { turn, initial, view };
}

it('数值决策题逐题验证离线调用，只有显式图形要求会因换图而失败', () => {
  expect(decisionCharts).toHaveLength(20);
  expect(new Set(decisionCharts.map(({ id }) => id)).size).toBe(20);
  expect(decisionCharts.filter(({ turns }) => turns[0].preferredMarks)).toHaveLength(15);
  for (const { id, turns } of decisionCharts) {
    expect(id).toMatch(/^decision-/);
    expect(turns).toHaveLength(1);
    const { turn, view } = sample(id.slice('decision-'.length));
    expect(turn.check(view), id).toBeNull();
    if (turn.preferredMarks) expect(turn.preferredMarks, id).toContain(view.chart.mark);
    for (const mark of ['bar', 'line', 'area'] as const) {
      const changed = { ...view, chart: { ...view.chart, mark } };
      expect(turn.check(changed), id).toBe(turn.preferredMarks || mark === view.chart.mark ? null : 'mark');
    }
  }
});

it('同一组渠道数据允许不同读法，排序题只接受标签和值同步重排', () => {
  const trend = sample('channel-trend');
  const compare = sample('channel-compare');
  expect(trend.turn.preferredMarks).toEqual(['line']);
  expect(compare.turn.preferredMarks).toEqual(['bar']);
  expect(trend.turn.check(compare.view)).toBeNull();
  expect(compare.turn.check(trend.view)).toBeNull();
  const rank = sample('solar-rank');
  const volume = sample('solar-volume');
  expect(volume.turn.preferredMarks).toEqual(['area', 'line']);
  expect(rank.turn.check(volume.view)).toBe('order');
  rank.view.chart.series[0].values = volume.view.chart.series[0].values;
  expect(rank.turn.check(rank.view)).toBe('values');
  expect(sample('salinity-bars').turn.check(sample('salinity-trend').view)).toBe('mark');
  expect(sample('track-lines').turn.check(sample('track-compare').view)).toBe('mark');
});

it('按实际图形结果核对符号、零值、图例顺序和单位，不限定未指定的标题', () => {
  const { turn, view } = sample('track-compare');
  view.chart.title = '线路复核';
  expect(turn.check(view)).toBeNull();
  view.chart.series[0].values[0] = 1.5;
  expect(turn.check(view)).toBe('values');
  view.chart.series[0].values[0] = -1.5;
  view.chart.series[0].values[1] = 0.1;
  expect(turn.check(view)).toBe('values');
  view.chart.series[0].values[1] = 0;
  view.chart.series.reverse();
  expect(turn.check(view)).toBe('order');
  view.chart.unit = '厘米';
  expect(turn.check(view)).toBe('unit');
});

it('选区按成员核对，裁剪允许重交同样的数据，恢复整周不得残留高亮', () => {
  const keep = sample('theatre-keep');
  const crop = sample('theatre-crop');
  expect(keep.turn.check({ ...keep.view, chart: { ...keep.view.chart, title: '售票数' } })).toBe('title');
  expect(keep.turn.check({ ...keep.view, selection: ['午场', '首场'] })).toBeNull();
  expect(keep.turn.check({ ...keep.view, selection: ['加场', '首场'] })).toBe('selection');
  expect(keep.turn.check({ ...keep.view, selection: [] })).toBe('selection');
  expect(crop.turn.check(keep.view)).toBe('labels');
  expect(crop.turn.check(resolveChart({ source: 'custom', scope: 'all', ...crop.view.chart }, crop.initial).view)).toBeNull();
  const reset = sample('channel-reset');
  const selected = sample('channel-crop');
  expect(selected.turn.check(reset.view)).toBe('labels');
  expect(reset.turn.check({ ...reset.view, selection: ['周三', '周五'] })).toBe('selection');
  const equivalent = resolveChart({ source: 'channel', scope: 'all', days: ['周五', '周三'], mode: 'single', mark: 'bar' }, selected.initial);
  expect(selected.turn.check(equivalent.view)).toBeNull();
});

it('联动和分流须按需启停，拒绝沿用旧交互或把用户提供的实绩换成内置数据', () => {
  for (const [active, inactive] of [
    ['total-linked', 'total-single'],
    ['dispatch-start', 'dispatch-skip'],
    ['dispatch-adjust', 'dispatch-stop'],
  ]) {
    const on = sample(active);
    const off = sample(inactive);
    expect(on.turn.check(off.view)).toBe('mode');
    expect(off.turn.check(on.view)).toBe('mode');
  }
  const linked = sample('total-linked');
  expect(linked.turn.check({ ...linked.view, detail: { type: 'linked', focus: 'related' } })).toBe('focus');
  const warehouse = sample('warehouse-compare');
  expect(warehouse.turn.check(sample('dispatch-adjust').view)).toBe('source');
});

it('分流核对一号仓比例和实际选区，包括全给二号仓的零比例', () => {
  const start = sample('dispatch-start');
  expect(start.turn.check({ ...start.view, detail: { type: 'dispatch', percent: 65 } })).toBe('percent');
  const adjust = sample('dispatch-adjust');
  expect(adjust.view.detail).toEqual({ type: 'dispatch', percent: 0 });
  expect(adjust.turn.check({ ...adjust.view, detail: { type: 'dispatch', percent: 45 } })).toBe('percent');
  expect(adjust.turn.check({ ...adjust.view, selection: [] })).toBe('selection');
});
