// @vitest-environment node
import { expect, it } from 'vitest';

import { renderAgentChartSVG } from '../../agent/src/chart';

import type { ChartData } from '../../agent/src/protocol';

const chart: ChartData = {
  title: '每周费用',
  mark: 'line',
  unit: '元',
  labels: ['甲', '乙', '丙', '丁', '戊'],
  series: [{ name: '费用', values: [-30, -18, 50, 30, 20] }],
};
const point = { index: 2, series: 0 };
const pair = { ...point, reference: { series: 0, index: 1 } };
const span = { from: 1, to: 3 };

it('区间从原数据取相邻三点，转折后只加空心环，连续区间只标两端', () => {
  const svg = renderAgentChartSVG(chart, ['乙'], true, undefined, { ...pair, span });
  expect(svg).toContain('区间 乙 至 丁 · 末点 费用 · 丁 30元 · 已选 乙');
  expect(svg.match(/data-chart-focus=/g)).toHaveLength(2);
  const [marks, annotation] = svg.split('<g data-chart-span="1:3">');
  const [, x, y] = [...marks.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)][3].map(Number);
  const [, cx, cy] = /<circle data-chart-context="3" cx="([^"]+)" cy="([^"]+)"/.exec(annotation)!.map(Number);
  expect(cx).toBeCloseTo(x);
  expect(cy).toBeCloseTo(y);
  const series = renderAgentChartSVG(chart, [], false, undefined, { ...pair, index: 3, span });
  expect(series).toContain('区间 乙 至 丁');
  expect(series).not.toMatch(/data-chart-context|末点/);
});

it.each([-100, 0, 50, 120])('目标 %i 落在扩展后的纵轴上，不改动数据点数量', (goal) => {
  const svg = renderAgentChartSVG(chart, [], false, { width: 300, height: 186 }, { ...point, goal });
  const [marks, annotation] = svg.split('<g data-chart-goal="' + goal + '">');
  expect(marks).toContain(' · 目标 ' + goal + '元');
  expect(annotation).toContain('>目标 ' + goal + ' 元</text>');
  const dots = [...marks.matchAll(/<circle cx="[^"]+" cy="([^"]+)"/g)].map((m) => Number(m[1]));
  expect(dots).toHaveLength(5);
  const [, y1, y2] = /<line x1="[^"]+" y1="([^"]+)" x2="[^"]+" y2="([^"]+)"/.exec(annotation)!.map(Number);
  expect(y1).toBe(y2);
  expect(y1).toBeGreaterThanOrEqual(0);
  expect(y1).toBeLessThan(186);
  expect(y1).toBeCloseTo(dots[2] + ((goal - 50) / (50 + 30)) * (dots[2] - dots[0]));
});

it('忽略失效区间、跨系列附加信息及无效目标，单位只写入文本', () => {
  const plain = renderAgentChartSVG(chart, [], false, undefined, pair);
  for (const span of [
    { from: -1, to: 3 },
    { from: 1, to: 5 },
    { from: 0.1, to: 2 },
    { from: 2, to: 3 },
  ]) {
    expect(renderAgentChartSVG(chart, [], false, undefined, { ...pair, span })).toBe(plain);
  }
  expect(renderAgentChartSVG(chart, [], false, undefined, { ...pair, goal: 42 })).toBe(plain);
  const two = { ...chart, series: [...chart.series, { ...chart.series[0], name: '其他' }] };
  expect(renderAgentChartSVG(two, [], false, undefined, { ...pair, span })).not.toContain('data-chart-span');
  expect(renderAgentChartSVG(two, [], false, undefined, { ...point, goal: 120 })).not.toContain('data-chart-goal');
  for (const goal of [NaN, Infinity, -Infinity]) expect(renderAgentChartSVG(chart, [], false, undefined, { ...point, goal })).toBe(renderAgentChartSVG(chart, [], false, undefined, point));
  expect(renderAgentChartSVG({ ...chart, unit: '&</text>' }, [], false, undefined, { ...point, goal: 20 })).toContain('>目标 20 &amp;&lt;/text&gt;</text>');
});
