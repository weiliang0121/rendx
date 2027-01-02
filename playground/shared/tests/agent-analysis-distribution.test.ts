import { expect, it } from 'vitest';

import { distributionFigure, resolveDistribution } from '../../agent/src/analysis-distribution.ts';

const periods = (values: number[]) => values.map((_, i) => '第' + (i + 1) + '期');

it('四分位数使用插值，恰好在 1.5 倍四分位距边界上的观测保留在须内', () => {
  const values = [3, 1, 4, 2];
  expect(resolveDistribution('销量', periods(values), values)).toMatchObject({ min: 1, q1: 1.75, median: 2.5, q3: 3.25, max: 4, outliers: [] });
  const edge = [-2, 1, 2, 3, 6];
  expect(resolveDistribution('温度', periods(edge), edge)).toMatchObject({ min: -2, max: 6, outliers: [] });
  const decimal = [0.1, 0.4, 0.5, 0.6, 0.9];
  expect(resolveDistribution('温度', periods(decimal), decimal)).toMatchObject({ min: 0.1, max: 0.9, outliers: [], headline: '温度的中位数为 0.5，没有离群点' });
});

it('插值的显示去掉浮点尾数，原始读数保留完整精度', () => {
  const values = [0.1, 0.1, 0.2, 0.2];
  expect(resolveDistribution('温度', periods(values), values).headline).toContain('0.15，');
  const close = [999999999999.9998, 999999999999.9999, 1e12];
  expect(resolveDistribution('温度', periods(close), close).headline).toContain(String(close[1]));
});

it('四分位距为零时仍保留两侧所有离群行，包括同值的不同期', () => {
  const values = [100, 1, 1, 1, 1, -20, 1, 1, 1, 100, 1, 1, 1];
  const labels = periods(values);
  const result = resolveDistribution('温度', labels, values);
  expect(result).toMatchObject({ min: 1, q1: 1, median: 1, q3: 1, max: 1, outliers: [0, 5, 9] });
  expect(result.headline).toContain('3 个离群点');
  expect(result.detail).toContain('1.5 倍四分位距');
  expect(result.detail).toContain('第1期（100）、第6期（-20）、第10期（100）');
  values.reverse();
  labels.reverse();
  expect(result.labels[0]).toBe('第1期');
  expect(result.values[0]).toBe(100);
});

it('拒绝错位、缺测或越界的输入，避免静默移除观测', () => {
  for (const values of [[1, 2], [0, 1, Infinity], [NaN, 1, 2], [1, 2, -1e12 - 1], Array(61).fill(0)]) {
    expect(() => resolveDistribution('温度', periods(values), values)).toThrow(RangeError);
  }
  expect(() => resolveDistribution('温度', ['甲', '乙'], [1, 2, 3])).toThrow(RangeError);
});

function draw(values: number[], width: number, dark = false) {
  const name = '仓库 <script> "$&" </title>';
  const labels = periods(values);
  labels[0] = name;
  const answer = resolveDistribution(name, labels, values);
  const svg = distributionFigure(answer, width, dark);
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  expect(root.querySelector('script,parsererror')).toBeNull();
  expect(root.querySelector('title')!.textContent).toContain(name);
  expect(root.getAttribute('viewBox')).toBe(`0 0 ${width} ${root.getAttribute('height')}`);
  const marks = Array.from(root.querySelectorAll('[data-row]'));
  expect(marks).toHaveLength(values.length);
  for (const [i, mark] of marks.entries()) {
    expect(mark.textContent).toContain(`${labels[i]} · ${name} ${values[i]}`);
    expect(mark.hasAttribute('data-outlier')).toBe(answer.outliers.includes(i));
  }
  return marks;
}

it.each([260, 1060])('宽度 %i 下散点共用横轴，同值的离群点分行显示，字段和期名按纯文本写入', (width) => {
  const marks = draw([10, 2, 3, 1, 3, 2, 2, 1, 10], width, width > 300);
  const x = marks.map((m) => Number(m.getAttribute('cx')));
  expect(x[0]).toBe(x[8]);
  expect(marks[0].getAttribute('cy')).not.toBe(marks[8].getAttribute('cy'));
  expect((x[1] - x[3]) / (x[0] - x[3])).toBeCloseTo(1 / 9);
  expect(marks[0].textContent).toContain('离群点');
});

it('60 期同值时保留所有原始点，极小数和大基数上的小差值也有可区分的位置', () => {
  const same = draw(Array(60).fill(0), 260);
  expect(new Set(same.map((m) => m.getAttribute('cy'))).size).toBe(60);
  expect(Number(same[0].getAttribute('cx'))).toBe(130);
  for (const values of [
    [-2e-310, -1e-310, 0],
    [1e12 - 0.01, 1e12 - 0.001, 1e12],
  ]) {
    const [a, b, c] = draw(values, 260).map((m) => Number(m.getAttribute('cx')));
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  }
});
