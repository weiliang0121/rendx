import { expect, it } from 'vitest';

import { relationColors, relationFigure } from '../../agent/src/relation-figure';

import type { RelationPlot } from '../../agent/src/relation-figure';

const sample: RelationPlot = {
  x: '库外气温（℃）',
  y: '电量（kWh）',
  points: [
    { id: 9, label: '记录 9', group: '乙', x: 0.5, y: 12 },
    { id: 3, label: '记录 3', group: '甲', x: -2.5, y: 28 },
    { id: 6, label: '记录 6', group: '甲', x: -1.5, y: 32 },
    { id: 7, label: '记录 7', group: '甲', x: -2, y: 33 },
    { id: 11, label: '记录 11', group: '乙', x: 2.5, y: 14 },
  ],
  overall: { x0: -2.5, y0: 34, x1: 2.5, y1: 9 },
  groups: [
    { name: '甲', fit: { x0: -2.5, y0: 29, x1: -1.5, y1: 33 } },
    { name: '乙', fit: null },
  ],
  focus: { id: 7, expected: 31 },
};

function draw(plot: RelationPlot, width = 560, dark = false) {
  const svg = relationFigure(plot, width, dark);
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  expect(root.querySelector('parsererror')).toBeNull();
  expect(root.getAttribute('viewBox')).toEqual('0 0 ' + width + ' 376');
  return root;
}
const num = (el: Element, attr: string) => Number(el.getAttribute(attr));

it.each([560, 1000])('宽度 %i 的分组和整体拟合共用散点标度，残差只在对应横坐标处画到组内线', (width) => {
  const dark = width === 1000;
  const root = draw(sample, width, dark);
  const colors = relationColors(dark);
  expect(root.querySelector('rect')?.getAttribute('fill')).toBe(dark ? '#171717' : '#fff');
  const hits = Array.from(root.querySelectorAll('[data-row]'));
  const marks = Array.from(root.querySelectorAll('g[fill="none"] circle'));
  expect(marks).toHaveLength(5);
  expect(hits.map((hit) => num(hit, 'data-row'))).toEqual([9, 3, 6, 7, 11]);
  for (const [i, mark] of marks.entries()) {
    expect(mark.getAttribute('fill')).toBe(colors[sample.points[i].group === '乙' ? 1 : 0]);
    expect(num(mark, 'cx')).toBeCloseTo(num(hits[i], 'cx'));
    expect(num(mark, 'cy')).toBeCloseTo(num(hits[i], 'cy'));
  }
  const all = root.querySelector('[data-fit="overall"]')!;
  expect(all.hasAttribute('stroke-dasharray')).toBe(true);
  expect(num(all, 'x1')).toBe(num(hits[1], 'cx'));
  expect(num(all, 'x2')).toBe(num(hits[4], 'cx'));
  expect(num(all, 'y2')).toBeGreaterThan(num(all, 'y1'));
  const fit = root.querySelector('[data-fit="group"][data-group="0"]')!;
  expect(root.querySelectorAll('[data-fit="group"]')).toHaveLength(1);
  expect(fit.getAttribute('stroke')).toBe(colors[0]);
  expect(fit.hasAttribute('stroke-dasharray')).toBe(false);
  expect(num(fit, 'x1')).toBe(num(hits[1], 'cx'));
  expect(num(fit, 'x2')).toBe(num(hits[2], 'cx'));
  const diff = root.querySelector('[data-deviation="7"]')!;
  const ring = root.querySelector('[data-focus="7"]')!;
  expect(num(diff, 'y1')).toBe(num(hits[3], 'cy'));
  expect(num(diff, 'x1')).toBe(num(diff, 'x2'));
  expect(num(diff, 'x1')).toBe(num(hits[3], 'cx'));
  expect(num(ring, 'cx')).toBe(num(diff, 'x1'));
  expect(num(ring, 'cy')).toBe(num(diff, 'y1'));
  expect(num(diff, 'y2')).toBeCloseTo((num(fit, 'y1') + num(fit, 'y2')) / 2);
  expect(num(diff, 'y2')).toBeGreaterThan(num(diff, 'y1'));
  expect(root.querySelector('g[pointer-events="none"]')?.textContent).toContain('X  -2   ·   Y  33');
  const label = root.querySelector('g[pointer-events="none"] rect')!;
  for (const hit of hits) {
    expect(num(hit, 'cx') < num(label, 'x') || num(hit, 'cx') > num(label, 'x') + num(label, 'width') || num(hit, 'cy') < num(label, 'y') || num(hit, 'cy') > num(label, 'y') + num(label, 'height')).toBe(true);
  }
});

it('行名、分组、轴名中的 XML 字符和替换模板均按纯文本显示', () => {
  const text = '仓库 "$&" <script> & </desc>\' / 站点（甲）';
  const root = draw({ ...sample, x: text, y: text, points: sample.points.map((p) => ({ ...p, label: text, group: text })), groups: [{ name: text, fit: null }] });
  expect(root.querySelector('script')).toBeNull();
  for (const axis of root.querySelectorAll('[data-axis]')) expect(axis.textContent).toBe(text);
  expect(root.querySelector('[data-row="7"] title')?.textContent).toBe([text, text, text + ' -2', text + ' 33'].join(' · '));
  expect(root.querySelector('g[pointer-events="none"]')?.textContent).toContain(text);
});

it('只有一个坐标时也保留所有行号和选中记录，未提供参照时不绘线', () => {
  const points = sample.points.map((p) => ({ ...p, x: 0, y: -3 }));
  const root = draw({ ...sample, points, groups: [], overall: null, focus: { id: 9 } });
  expect(root.querySelectorAll('[data-fit],[data-deviation]')).toHaveLength(0);
  expect(root.querySelectorAll('[data-row]')).toHaveLength(5);
  const ring = root.querySelector('[data-focus="9"]')!;
  for (const hit of root.querySelectorAll('[data-row]')) {
    expect(num(hit, 'cx')).toBe(num(ring, 'cx'));
    expect(num(hit, 'cy')).toBe(num(ring, 'cy'));
    expect(hit.textContent).toContain('重合 5 条');
  }
  expect(num(ring, 'cx')).toBeGreaterThan(200);
  expect(num(ring, 'cx')).toBeLessThan(360);
});

it.each([
  [1e-15, 2e-15],
  [1e12 - 0.001, 1e12],
  [-2e-310, -1e-310],
])('接近的数值 %s 与 %s 保留可区分的点位和刻度', (a, b) => {
  const points = [
    { id: 0, label: '零', x: a, y: b },
    { id: 1, label: '壹', x: b, y: a },
  ];
  const root = draw({ ...sample, points, groups: [], overall: null, focus: { id: 0 } });
  const [first, last] = root.querySelectorAll('[data-row]');
  for (const attr of ['cx', 'cy']) {
    expect(num(first, attr)).toBeLessThan(num(last, attr));
    expect(num(first, attr)).toBeGreaterThan(8);
    expect(num(last, attr)).toBeLessThan((attr === 'cx' ? 560 : 376) - 8);
  }
  expect(first.textContent).toContain(String(a));
  for (const key of ['x', 'y']) {
    const labels = Array.from(root.querySelectorAll('[data-tick="' + key + '"]'), (t) => t.textContent);
    expect(new Set(labels).size).toBeGreaterThanOrEqual(2);
    expect(new Set(labels).size).toBe(labels.length);
  }
});
