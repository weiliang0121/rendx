// @vitest-environment node
import { expect, it } from 'vitest';

import { renderAnnotationStudy } from '../../agent/src/annotation-render';
import { renderAgentChartSVG } from '../../agent/src/chart';

import type { ChartData } from '../../agent/src/protocol';

const chart: ChartData = {
  title: '分站客流',
  labels: ['甲', '乙', '丙', '丁', '戊'],
  mark: 'line',
  unit: '人',
  series: [{ name: '进站', values: [10, 5, 15, 12, 17] }],
};
const turn = { series: 0, index: 2, reference: { series: 0, index: 1 }, span: { from: 1, to: 3 } };
const size = { width: 640, height: 280 };

it('普通图完全移除解读，旧标注和目标线沿用原静态导出', () => {
  const plain = renderAnnotationStudy(chart, turn, size, false, 'plain');
  expect(plain.svg).toBe(renderAgentChartSVG(chart, [], false, size));
  expect(plain).toMatchObject({ markup: '', boxes: [], extraTop: 0 });
  const legacy = renderAnnotationStudy(chart, turn, size, false, 'legacy');
  expect(legacy.svg).toBe(renderAgentChartSVG(chart, [], false, size, turn));
  const goal = { series: 0, index: 2, goal: 18 };
  expect(renderAnnotationStudy(chart, goal, size, true, 'auto').svg).toBe(renderAgentChartSVG(chart, [], true, size, goal));
});

it('转折区间只沿原图的乙丙、丙丁两段绘制箭头，三张标签分别对准真实读数', () => {
  const { svg, markup } = renderAnnotationStudy(chart, turn, size, false, 'auto');
  const marks = svg.split(markup)[0];
  const points = [...marks.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)].map((m) => m.slice(1).map(Number));
  expect(points).toHaveLength(5);
  const [, left, width] = /data-annotation-range="1:3"><rect x="([^"]+)"[^>]* width="([^"]+)"/.exec(markup)!.map(Number);
  expect(points.filter(([x]) => x >= left && x <= left + width)).toEqual(points.slice(1, 4));
  const arrows = [...markup.matchAll(/data-annotation-arrow="(\w+)" d="M([^ ]+) ([^l]+)l/g)];
  expect(arrows.map((m) => m[1])).toEqual(['up', 'down']);
  for (const [i, [, , x, y]] of arrows.entries()) {
    const [ax, ay] = points[i + 1];
    const [bx, by] = points[i + 2];
    // SVG 的 y 轴向下。箭头尖端应在原线段上，且越过中点指向后一行。
    expect((Number(x) - ax) * (by - ay)).toBeCloseTo((Number(y) - ay) * (bx - ax));
    expect(Number(x)).toBeGreaterThan((ax + bx) / 2);
    expect(Number(x)).toBeLessThan(bx);
  }
  for (const [i, role] of ['reference', 'point', 'context'].entries()) {
    const [x, y] = points[i + 1];
    expect(markup).toContain('data-annotation-anchor="' + role + '" cx="' + x + '" cy="' + y + '"');
    expect(markup).toContain('data-annotation-leader="' + role + '"');
    const label = markup.split('data-annotation-label="' + role + '"')[1].split('</g>')[0];
    expect(label).toContain('>' + chart.labels[i + 1] + '</text>');
    expect(label).toContain('>' + chart.series[0].values[i + 1] + ' 人</text>');
  }
});

it('持平段和柱形区间不加方向箭头，全程比较保留轴下标记', () => {
  const span = { ...turn, index: 3 };
  const flat = { ...chart, series: [{ name: '进站', values: [10, 5, 5, 12, 17] }] };
  const line = renderAnnotationStudy(flat, span, size, true, 'auto');
  expect(line.markup.match(/data-annotation-arrow="\w+"/g)).toEqual(['data-annotation-arrow="up"']);
  expect(line.markup).not.toContain('data-annotation-label="context"');
  const bar = renderAnnotationStudy({ ...chart, mark: 'bar' }, span, size, true, 'auto');
  expect(bar.markup).toContain('data-annotation-range="1:3"');
  expect(bar.markup).not.toContain('data-annotation-arrow');
  const change = renderAnnotationStudy(chart, { series: 0, index: 4, reference: { series: 0, index: 0 }, comparison: 'change' }, size, true, 'auto');
  expect(change.svg.match(/data-chart-step=/g)).toHaveLength(4);
  expect(change.markup).not.toMatch(/data-annotation-(range|arrow)/);
});

it('同项跨系列差距连接两根柱的实际端点，跨项和同值均不连线', () => {
  const data: ChartData = { ...chart, mark: 'bar', series: [...chart.series, { name: '出站', values: [-7, 5, 9, 11, 10] }] };
  const pair = (index: number, other: number) => renderAnnotationStudy(data, { series: 0, index, reference: { series: 1, index: other } }, size, false, 'auto');
  const { svg, markup } = pair(0, 0);
  const bars = [...svg.split(markup)[0].matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)].slice(1);
  const [, x, y, width] = bars[0].map(Number);
  const [, bx, by, bw, bh] = bars[1].map(Number);
  const [, start, bottom, middle, top, end] = /data-annotation-gap="" d="M([^ ]+) ([^H]+)H([^V]+)V([^H]+)H([^"]+)"/.exec(markup)!.map(Number);
  expect(start).toBeCloseTo(bx + bw / 2);
  expect(bottom).toBeCloseTo(by + bh);
  expect(end).toBeCloseTo(x + width / 2);
  expect(top).toBeCloseTo(y);
  expect(middle).toBeCloseTo((start + end) / 2);
  expect(pair(0, 1).markup).not.toContain('data-annotation-gap');
  expect(pair(1, 1).markup).not.toContain('data-annotation-gap');
});

it('窄屏外置标签扩展 SVG 顶边，内图保留原宽高和点位', () => {
  const narrow = { width: 260, height: 165 };
  const { svg, markup, extraTop } = renderAnnotationStudy(chart, turn, narrow, true, 'auto');
  expect(extraTop).toBeGreaterThan(0);
  const height = narrow.height + extraTop;
  expect(svg.split('>')[0]).toContain('width="260" height="' + height + '" viewBox="0 -' + extraTop + ' 260 ' + height + '"');
  expect(svg).toContain('viewBox="0 0 260 165"');
  expect(svg).toContain('</svg>' + markup + '</svg>');
  const labels = [...markup.matchAll(/data-annotation-label="[^"]+"[^>]*><rect [^>]*y="([^"]+)"[^>]*height="([^"]+)"/g)];
  expect(labels).toHaveLength(3);
  for (const [, y, h] of labels) {
    expect(Number(y)).toBeGreaterThanOrEqual(-extraTop);
    expect(Number(y) + Number(h)).toBeLessThanOrEqual(0);
  }
});

it('长分类保留首尾，完整名称写入描述，标签与读数按 XML 文本转义', () => {
  const labels = ['甲', '乙', '首<校验和特殊符号非常长的字符串&末', '丁', '戊'];
  const data = { ...chart, labels, title: '<分站&客流>', unit: '$&</text><&\u0000' };
  const { svg, markup } = renderAnnotationStudy(data, turn, { width: 260, height: 165 }, true, 'auto');
  expect(svg).toContain('<title>&lt;分站&amp;客流&gt;</title>');
  expect(svg).toMatch(/<desc>[^<]*首&lt;校验和特殊符号非常长的字符串&amp;末/);
  expect(markup).toMatch(/>首&lt;[^<]*…[^<]*&amp;末<\/text>/);
  expect(markup).toContain('lengthAdjust="spacingAndGlyphs">15 $&amp;&lt;/text&gt;&lt;&amp;�</text>');
  expect(svg).not.toContain('\u0000');
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
});
