import { estimateTextWidth } from '@weiliang0121/rendx-chart-plugin';
import { expect, it } from 'vitest';

import { hourlyBoxes, TEMPERATURE_READINGS } from '../../agent/src/hourly-data';
import { hourlyFigure } from '../../agent/src/hourly-figure';

const boxes = hourlyBoxes(TEMPERATURE_READINGS);

function parse(svg: string) {
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc.documentElement;
}

function number(element: Element, key: string) {
  return Number(element.getAttribute(key));
}

it.each([false, true])('同一标度下的箱、命中条和离群点逐列对齐，深色主题 %s', (dark) => {
  const root = parse(hourlyFigure(boxes, { intent: 'overview', hour: 14, other: 9 }, 1100, dark));
  expect(root.getAttribute('viewBox')).toBe('0 0 1100 380');
  expect(root.querySelector('rect')?.getAttribute('fill')).toBe(dark ? '#171717' : '#fff');
  const hits = Array.from(root.querySelectorAll('[data-hour]'));
  expect(hits.map((el) => number(el, 'data-hour'))).toEqual(boxes.map((box) => box.hour));
  const centers = hits.map((el) => number(el, 'x') + number(el, 'width') / 2);
  const marks = Array.from(root.querySelectorAll('path[d*="Z"]'));
  expect(marks).toHaveLength(24);
  const xs = marks
    .map((el) => {
      const [, left, right] = /^M([^,]+),[^L]+L([^,]+)/.exec(el.getAttribute('d')!)!;
      return (Number(left) + Number(right)) / 2;
    })
    .sort((a, b) => a - b);
  xs.forEach((x, i) => expect(x).toBeCloseTo(centers[i], 1));
  const dots = Array.from(root.querySelectorAll('circle'));
  expect(dots.map((el) => number(el, 'cx'))).toEqual(boxes.flatMap((box, i) => box.outliers.map(() => centers[i])));
  for (const dot of dots) {
    expect(number(dot, 'cy') - number(dot, 'r')).toBeGreaterThan(number(hits[0], 'y'));
    expect(number(dot, 'cy') + number(dot, 'r')).toBeLessThan(380 - 36);
  }
  expect(root.querySelector('[data-annotation="spread"]')?.textContent).toContain('09 时 · 四分位距 0.62 ℃');
  expect(root.querySelector('[data-annotation="median"]')?.textContent).toContain('14 时 · 中位数 4.58 ℃');
  expect(root.querySelector('[data-reading]')).toBeNull();
});

it.each([720, 1100])('离群点按原始读数配对日期和时刻，标注与对应点同高，图宽 %i', (width) => {
  const root = parse(hourlyFigure(boxes, { intent: 'outliers', hour: 18 }, width, false));
  const texts = Array.from(root.querySelectorAll('[data-reading]'));
  expect(texts.map((el) => el.textContent)).toEqual(['06-11 18:55 · 3.37 ℃', '06-08 18:15 · 5.18 ℃', '06-04 18:45 · 5.46 ℃']);
  const hit = root.querySelector('[data-hour="18"]')!;
  const x = number(hit, 'x') + number(hit, 'width') / 2;
  const dots = Array.from(root.querySelectorAll('circle')).filter((dot) => Math.abs(number(dot, 'cx') - x) < 0.01);
  expect(texts.map((el) => number(el, 'y'))).toEqual(dots.map((dot) => number(dot, 'cy')));
  expect(parse(hourlyFigure(boxes, { intent: 'explain', hour: 18 }, width, false)).querySelector('[data-reading]')).toBeNull();
});

it('避开相邻箱须，优先换边，其次省略时间，最后才省略整条读数', () => {
  const root = parse(hourlyFigure(boxes, { intent: 'outliers', hour: 11 }, 720, true));
  expect(root.querySelector('[data-reading]')?.getAttribute('text-anchor')).toBe('end');
  function crowded(distance: number) {
    const readings = boxes.flatMap(({ hour }) =>
      Array.from({ length: 8 }, (_, i) => ({
        date: '2026-01-01',
        time: String(hour).padStart(2, '0') + ':0' + i,
        value: Math.abs(hour - 10) === distance || (hour === 10 && i === 0) ? 5 : 0,
      })),
    );
    return parse(hourlyFigure(hourlyBoxes(readings), { intent: 'outliers', hour: 10 }, 720, false));
  }
  expect(crowded(4).querySelector('[data-reading]')?.textContent).toBe('5.00 ℃');
  expect(crowded(1).querySelector('[data-reading]')).toBeNull();
});

it.each([
  [0, 1],
  [23, 22],
  [13, 12],
])('相邻的 %i 与 %i 时标注不重叠，且不越过窄画布', (hour, other) => {
  const root = parse(hourlyFigure(boxes, { intent: 'compare', hour, other }, 720, false));
  const labels = Array.from(root.querySelectorAll('[data-annotation] text'));
  expect(labels).toHaveLength(2);
  let end = 0;
  for (const label of labels) {
    const half = estimateTextWidth(label.textContent!, number(label, 'font-size')) / 2;
    const x = number(label, 'x');
    expect(x - half).toBeGreaterThan(end);
    end = x + half;
    expect(end).toBeLessThan(720);
  }
});

it('标注来自当前读数，离群点保留重合的观测，常量组不虚构极差', () => {
  const readings = [-5, -5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6].map((value, i) => ({ date: '2026-01-01', time: '00:' + String(i).padStart(2, '0'), value }));
  const sample = hourlyBoxes(readings);
  const outliers = parse(hourlyFigure(sample, { intent: 'outliers', hour: 0 }, 720, true));
  expect(outliers.querySelectorAll('circle')).toHaveLength(3);
  expect(outliers.querySelector('[data-annotation]')?.textContent).toContain('00 时 · 离群点 3 个');
  expect(outliers.querySelector('[data-reading="-5"]')?.textContent).toBe('-5.00 ℃ × 2');
  const flat = hourlyBoxes(readings.slice(2, 11));
  const plain = parse(hourlyFigure(flat, { intent: 'outliers' }, 720, true));
  expect(plain.querySelector('circle, [data-annotation]')).toBeNull();
  const spread = parse(hourlyFigure(flat, { intent: 'spread', hour: 0 }, 720, false));
  expect(spread.querySelector('[data-annotation]')?.textContent).toContain('四分位距 0.00 ℃ · 箱体 0.00 至 0.00 ℃');
});
