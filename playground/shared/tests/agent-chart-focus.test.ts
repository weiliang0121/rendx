// @vitest-environment node
import { expect, it } from 'vitest';

import { chartColors, renderAgentChartSVG } from '../../agent/src/chart';

import type { ChartData } from '../../agent/src/protocol';

const chart: ChartData = {
  title: '费用',
  mark: 'bar',
  unit: '元',
  labels: ['相同前缀的渠道年度费用对照表去年', '相同前缀的渠道年度费用对照表本年'],
  series: [
    { name: '线下', values: [130, 0] },
    { name: '线上', values: [-120.5, 135] },
  ],
};
const size = { width: 230, height: 180 };

it('单点和跨期比较分别显示原始横轴标签，普通图没有标注', () => {
  const data = { ...chart, labels: ['1 月', '2 月'], series: [chart.series[0]] };
  const point = { series: 0, index: 1 };
  const single = renderAgentChartSVG(data, [], false, size, point).split('<g data-chart-focus="point"')[1];
  expect(single).toMatch(/>0元<\/text>.*data-chart-dimension[^>]*>2 月<\/text>/);
  const pair = renderAgentChartSVG(data, [], true, size, { ...point, reference: { series: 0, index: 0 } });
  const [, a, b] = pair.split(/<g data-chart-focus="(?:point|reference)"/);
  expect(a).toContain('>2 月</text>');
  expect(b).toContain('>1 月</text>');
  expect(renderAgentChartSVG(data, [], false, size)).not.toContain('data-chart-dimension');
});

it('同一类别分系列写入可见文本，分类和系列名称均转义', () => {
  const data = { ...chart, labels: ['A&B', '乙'], series: [{ ...chart.series[0], name: '<甲>' }, chart.series[1]] };
  const svg = renderAgentChartSVG(data, [], false, undefined, { series: 0, index: 0, reference: { series: 1, index: 0 } });
  const [, target, base] = svg.split(/<g data-chart-focus="(?:point|reference)"/);
  expect(target).toContain('>A&amp;B · &lt;甲&gt;</text>');
  expect(base).toContain('>A&amp;B · 线上</text>');
});

it.each(['bar', 'line', 'area'] as const)('%s 标注对准实际的柱端或点，保留原始读数和选区', (mark) => {
  for (const index of [0, 1]) {
    const focus = { series: 1, index };
    const svg = renderAgentChartSVG({ ...chart, mark }, [chart.labels[0]], true, size, focus);
    const [marks, note] = svg.split('<g data-chart-focus="point"');
    const value = chart.series[1].values[index];
    expect(marks).toContain('突出 线上 · ' + chart.labels[index] + ' ' + value + '元 · 已选 ' + chart.labels[0]);
    expect(note).toContain('>' + value + '元</text>');
    expect(note).toContain('…' + (index ? '本年' : '去年') + ' · 线上</text>');
    const [, x, y] = /<circle cx="([^"]+)" cy="([^"]+)"/.exec(note)!;
    if (mark === 'bar') {
      const bars = [...marks.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)];
      const [, left, top, width, height] = bars[2 + index * 2].map(Number);
      expect(Number(x)).toBeCloseTo(left + width / 2);
      expect(Number(y)).toBeCloseTo(value < 0 ? top + height : top);
    } else {
      const [, cx, cy] = [...marks.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)][2 + index];
      expect(Number(x)).toBeCloseTo(Number(cx));
      expect(Number(y)).toBeCloseTo(Number(cy));
    }
  }
});

it('单独突出系列时令目标覆盖重合点，颜色可区分且无额外标注', () => {
  const focus = { series: 0 };
  const colors = chartColors(false, focus);
  expect(new Set(colors).size).toBe(4);
  const svg = renderAgentChartSVG({ ...chart, mark: 'area' }, [], false, size, focus);
  expect(svg).toContain(' · 突出 线下</desc>');
  expect(svg).not.toContain('data-chart-focus');
  expect(svg).toContain('fill="' + colors[1] + '26"');
  expect(svg.lastIndexOf(colors[0])).toBeGreaterThan(svg.lastIndexOf(colors[1]));
  expect(svg).toContain('stroke="' + colors[0] + '" stroke-width="3"');
});

it('保留零值，单位只作为 XML 文本，失效的点位不会写出错误的标注', () => {
  const data = { ...chart, unit: '$&</text><&\u0000', series: [chart.series[0]] };
  const svg = renderAgentChartSVG(data, [], false, size, { series: 0, index: 1 });
  expect(svg).toContain('>0$&amp;&lt;/text&gt;&lt;&amp;�</text>');
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  expect(renderAgentChartSVG(data, [], false, size, { series: 0, index: 2 })).toBe(renderAgentChartSVG(data, [], false, size));
});

it('同分类比较使用两个实际柱端和系列色，不额外连接分组柱', () => {
  const focus = { series: 0, index: 0, reference: { series: 1, index: 0 } };
  const svg = renderAgentChartSVG(chart, [], false, size, focus);
  const [marks, target, reference] = svg.split(/<g data-chart-focus="(?:point|reference)"/);
  const palette = chartColors(false, focus);
  expect(marks).toContain('突出 线下 · ' + chart.labels[0] + ' 130元 · 基准 线上 · ' + chart.labels[0] + ' -120.5元');
  expect(marks).not.toContain('stroke-dasharray="3 4"');
  const bars = [...marks.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)].slice(1);
  for (const [i, note] of [target, reference].entries()) {
    const [, left, top, width, height] = bars[i].map(Number);
    const [, x, y] = /<circle cx="([^"]+)" cy="([^"]+)"/.exec(note)!.map(Number);
    expect(x).toBeCloseTo(left + width / 2);
    expect(y).toBeCloseTo(i ? top + height : top);
    expect(note).toContain('>' + chart.series[i].values[0] + '元</text>');
    expect(note).toContain((i ? 'stroke' : 'fill') + '="' + palette[i] + '"');
    expect(palette[i]).toBe(chartColors(false, { series: i })[i]);
  }
});

it('只给同一列上有间距的两点加虚线，跨列和同值都不连线', () => {
  const data = { ...chart, mark: 'line' as const };
  const target = { series: 0, index: 0 };
  const pair = (reference: typeof target) => renderAgentChartSVG(data, [], false, size, { ...target, reference });
  expect(pair({ series: 1, index: 0 })).toContain('stroke-dasharray="3 4"');
  expect(pair({ series: 0, index: 1 })).not.toContain('stroke-dasharray="3 4"');
  const equal = { ...data, series: [chart.series[0], { name: '其他', values: chart.series[0].values }] };
  const svg = renderAgentChartSVG(equal, [], true, size, { ...target, reference: { series: 1, index: 0 } });
  expect(svg).not.toContain('stroke-dasharray="3 4"');
  expect(svg.match(/>130元<\/text>/g)).toHaveLength(2);
});

it('基准越界、与目标重复或只突出系列时回退到原有标注', () => {
  const target = { series: 0, index: 1 };
  for (const reference of [target, { series: 1, index: -1 }, { series: 2, index: 0 }]) {
    expect(renderAgentChartSVG(chart, [], false, size, { ...target, reference })).toBe(renderAgentChartSVG(chart, [], false, size, target));
  }
  expect(renderAgentChartSVG(chart, [], false, size, { series: 0, reference: target })).toBe(renderAgentChartSVG(chart, [], false, size, { series: 0 }));
});
