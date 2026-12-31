// @vitest-environment node
import { expect, it } from 'vitest';

import { complexCharts } from '../../../bench/agent-visualization/complex-charts.ts';
import { readRequest, resolveChart } from '../../agent/src/resolve-chart.ts';

import type { Challenge } from '../../../bench/agent-visualization/challenges.ts';
import type { View } from '../../agent/src/protocol.ts';

const [dates, modes, custom, history] = complexCharts;

function replay({ initial, turns }: Challenge) {
  const figures: View[] = [];
  if (initial && initial.source !== 'diagram') figures.push(initial);
  return turns.map((turn) => {
    if (turn.tool !== 'draw_chart') throw new Error(turn.question);
    const current = figures[turn.focus ?? figures.length - 1];
    const { view } = readRequest({ view: current, messages: [{ role: 'user', content: turn.question }] });
    expect(view).toEqual(current);
    const result = resolveChart(structuredClone(turn.args), current).view;
    expect(turn.check(result), turn.question).toBeNull();
    figures.push(result);
    return { ...turn, result };
  });
}

it('点名的日期覆盖原选区，恢复整周沿用当前图形和渠道', () => {
  const [selected, named, restored] = replay(dates);
  expect(named.focus).toBe(0);
  expect(selected.check(named.result)).toBe('labels');
  expect(named.check(selected.result)).toBe('labels');
  expect(restored.check(named.result)).toBe('labels');
  for (const { check, result } of [named, restored]) {
    expect(check({ ...result, chart: { ...result.chart, mark: 'bar' } })).toBe('mark');
    result.chart.series[0].values[0]++;
    result.chart.series[1].values[0]--;
    expect(check(result)).toBe('values');
  }
});

it('修改分流比例后切到联动再关闭，防止沿用旧模式、漏算日期或擅自恢复整周', () => {
  const [first, changed, linked, single] = replay(modes);
  expect(changed.check(first.result)).toBe('percent');
  expect(changed.check(linked.result)).toBe('mode');
  expect(linked.check(changed.result)).toBe('mode');
  expect(single.check({ ...single.result, detail: linked.result.detail })).toBe('mode');
  for (const { check, result, args } of [first, changed, linked, single]) {
    expect(check(resolveChart({ ...args, scope: 'all', days: [] }, result).view)).toBe('labels');
    if (result.detail) {
      expect(check({ ...result, selection: ['周二'] })).toBe('selection');
      expect(check({ ...result, selection: [...result.chart.labels] })).toBeNull();
    }
  }
});

it('即使读数能按名称对上，也要保留指定的巡检和图例顺序，换图后仍核对负数和零', () => {
  for (const { check, result } of replay(custom)) {
    const { chart } = result;
    chart.title = '巡检记录';
    expect(check(result)).toBeNull();
    chart.series.reverse();
    expect(check(result)).toBe('order');
    chart.series.reverse();
    chart.series[0].values[0] = 1.25;
    expect(check(result)).toBe('values');
    chart.series[0].values[0] = -1.25;
    chart.series[0].values[1] = 1;
    expect(check(result)).toBe('values');
    chart.series[0].values[1] = 0;
    chart.labels.reverse();
    for (const row of chart.series) row.values.reverse();
    expect(check(result)).toBe('order');
  }
});

it('两次切回旧图分别指向原订单图和骑行图，追随最近结果都会答错', () => {
  const [ride, orders, again] = replay(history);
  expect([orders.focus, again.focus]).toEqual([0, 1]);
  expect(orders.check(resolveChart(orders.args, ride.result).view)).toBe('source');
  expect(again.check(resolveChart(again.args, orders.result).view)).toBe('source');
  expect(again.check(ride.result)).toBe('mark');
});
