import { expect, it } from 'vitest';

import { patternFigure } from '../../agent/src/pattern-figure';

import type { PatternMark, PatternPlot } from '../../agent/src/pattern-figure';

const sample: PatternPlot = {
  labels: Array.from({ length: 12 }, (_, i) => '18:' + String(i * 5).padStart(2, '0')),
  values: [4.24, 4.33, 4.38, 5.18, 4.32, 4.19, 4.12, 4.11, 4.07, 4.11, 4.17, 4.25],
  unit: '℃',
  start: 1,
  end: 4,
  boundary: 4.29,
  boundaryLabel: '上四分位数',
};

function draw(plot: PatternPlot, mark: PatternMark, width = 560, dark = false) {
  const svg = patternFigure(plot, mark, width, dark);
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  expect(root.querySelector('parsererror')).toBeNull();
  expect(root.getAttribute('viewBox')).toBe(`0 0 ${width} 252`);
  expect(root.querySelector('rect')?.getAttribute('fill')).toBe(dark ? '#171717' : '#fff');
  return root;
}

function num(element: Element, key: string) {
  return Number(element.getAttribute(key));
}

function vertices(element: Element) {
  return Array.from(element.getAttribute('d')!.matchAll(/[ML]([^ ]+) ([^ ]+)/g), ([, x, y]) => [Number(x), Number(y)]);
}

it.each([560, 1100])('图宽 %i 时切换图形保留时间列和原始读数，界限与高亮点共用实际标度', (width) => {
  const columns = new Set<string>();
  for (const mark of ['line', 'bar', 'area'] as const) {
    const root = draw(sample, mark, width, width === 1100);
    const focus = root.querySelector('[data-pattern-start="1"][data-pattern-end="4"]')!;
    const times = Array.from(focus.querySelectorAll('text')).filter((el) => el.textContent?.includes(':'));
    expect(times.map((el) => el.textContent)).toEqual(sample.labels);
    columns.add(times.map((el) => num(el, 'x')).join(','));
    const dots = Array.from(focus.querySelectorAll('[data-slot]'));
    expect(dots.map((el) => num(el, 'data-slot'))).toEqual([1, 2, 3, 4]);
    expect(Array.from(focus.querySelectorAll('[data-reading]'), (el) => Number(el.textContent))).toEqual(sample.values.slice(1, 5));
    expect(focus.querySelectorAll('[data-boundary]')).toHaveLength(1);
    const limit = focus.querySelector('[data-boundary="4.29"]')!;
    expect(focus.textContent).toContain('上四分位数 4.29 ℃');
    const [first, , peak] = dots;
    const dy = (num(peak, 'cy') - num(first, 'cy')) / (sample.values[3] - sample.values[1]);
    expect(dy).toBeLessThan(0);
    expect(num(limit, 'y1')).toBeCloseTo(num(first, 'cy') + dy * (sample.boundary - sample.values[1]));
    expect(num(limit, 'y2')).toBe(num(limit, 'y1'));
    const zeroY = num(first, 'cy') - dy * sample.values[1];
    if (mark === 'line') expect(zeroY).toBeGreaterThan(252);
    else expect(zeroY).toBeLessThan(252);

    const bars = root.querySelectorAll('rect[stroke="none"]');
    const paths = root.querySelectorAll('path');
    expect(bars).toHaveLength(mark === 'bar' ? 12 : 0);
    expect(paths).toHaveLength(mark === 'bar' ? 0 : mark === 'line' ? 1 : 2);
    for (const dot of dots) {
      const i = num(dot, 'data-slot');
      const point = [num(dot, 'cx'), num(dot, 'cy')];
      expect(point[0]).toBe(num(times[i], 'x'));
      if (mark === 'bar') {
        expect(num(bars[i], 'x') + num(bars[i], 'width') / 2).toBeCloseTo(point[0]);
        expect(num(bars[i], 'y')).toBeCloseTo(point[1]);
        expect(num(bars[i], 'y') + num(bars[i], 'height')).toBeCloseTo(zeroY);
      } else {
        for (const path of paths) expect(vertices(path)[i]).toEqual(point);
        if (mark === 'area') expect(vertices(paths[0])[23 - i][1]).toBeCloseTo(zeroY);
      }
    }
  }
  expect(columns.size).toBe(1);
});

it('窄屏陡升和陡降处的标签避开折线及界限，长区间保留所有时间槽', () => {
  const root = draw({ ...sample, start: 0, end: 11 }, 'line');
  const labels = root.querySelectorAll('[data-reading]');
  const dots = root.querySelectorAll('[data-slot]');
  expect(labels).toHaveLength(12);
  expect(dots).toHaveLength(12);
  for (const i of [2, 4]) expect(num(labels[i], 'y')).toBeGreaterThan(num(dots[i], 'cy'));
  expect(num(labels[3], 'y')).toBeLessThan(num(dots[3], 'cy'));
  const limit = num(root.querySelector('[data-boundary]')!, 'y1');
  for (const label of labels) expect(Math.abs(num(label, 'y') - limit)).toBeGreaterThan(9);
});

it.each(['line', 'bar', 'area'] as const)('负值、单点、常量和外部界限可见，其他单位按原值显示，%s', (mark) => {
  const plot = { ...sample, start: 11, end: 11, unit: '件', boundary: -4.00125, boundaryLabel: '下界 <参考> & $&', values: Array(12).fill(-3) };
  const root = draw(plot, mark, 560, true);
  expect(root.querySelector('参考')).toBeNull();
  expect(root.querySelector('[data-pattern-start]')?.textContent).toContain('下界 <参考> & $& -4.00125 件');
  expect(root.querySelectorAll('[data-slot]')).toHaveLength(1);
  const dot = root.querySelector('[data-slot="11"]')!;
  expect(root.querySelector('[data-reading]')?.textContent).toBe('-3');
  const limit = num(root.querySelector('[data-boundary]')!, 'y1');
  expect(limit).toBeGreaterThan(num(dot, 'cy'));
  expect(limit).toBeLessThan(230);
  if (mark === 'bar') expect(num(root.querySelector('rect[stroke="none"]')!, 'y')).toBeLessThan(num(dot, 'cy'));
  if (mark === 'area') expect(vertices(root.querySelector('path')!)[12][1]).toBeLessThan(num(dot, 'cy'));
  const flat = draw({ ...plot, boundary: 0, values: Array(12).fill(0) }, mark);
  expect(num(flat.querySelector('[data-boundary]')!, 'y1')).toBeCloseTo(num(flat.querySelector('[data-slot]')!, 'cy'));
});
