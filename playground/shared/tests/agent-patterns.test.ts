// @vitest-environment node
import { expect, it } from 'vitest';

import { findPatterns } from '../../agent/src/patterns';

const band = { lowerFence: -5, q1: -2, q3: 2, upperFence: 5 };

function series(cycle: string, values: number[], start = 0) {
  return values.map((value, i) => ({ cycle, slot: start + i, value }));
}

it('按批次和工位识别单次偏差，栅栏等值可作邻居，逆序输入保持原样', () => {
  const samples = [...series('B', [0, -6, 0]), ...series('A', [-5, 6, 5, -7, 0]).reverse()];
  const original = structuredClone(samples);
  expect(findPatterns(samples, band)).toEqual([
    {
      kind: 'isolated',
      spans: [
        { cycle: 'A', start: 1, end: 1, side: 'high' },
        { cycle: 'A', start: 3, end: 3, side: 'low' },
        { cycle: 'B', start: 1, end: 1, side: 'low' },
      ],
    },
  ]);
  expect(samples).toEqual(original);
});

it('单次要求同周期前后各一格在栅栏内，拒绝首尾、缺邻居、跨周期与连续越界', () => {
  const samples = [...series('A', [6, 0, -9, 7, 0, 8, 8, 0, -6]), ...series('B', [0, 9], 9), ...series('B', [0], 12)];
  expect(findPatterns(samples, band)).toEqual([]);
});

it('严格越过四分位数才累计，持续段按长度降序再按时间排序，偏向反转就分段', () => {
  const samples = [...series('B', [-3, -3, -3, -3]), ...series('A', [3, 3, 3, 2, 3, 3, 3, 3, -3, -3, -3, -3, -3, -2, -3, -3, -3])];
  expect(findPatterns(samples, band)).toEqual([
    {
      kind: 'sustained',
      spans: [
        { cycle: 'A', start: 8, end: 12, side: 'low' },
        { cycle: 'A', start: 4, end: 7, side: 'high' },
        { cycle: 'B', start: 0, end: 3, side: 'low' },
      ],
    },
  ]);
});

it('重复优先选支持周期最多的公共区间，三个模式的证据可以重合', () => {
  const samples = [...series('A', [3, 3, 6, 3, 3, 3]), ...series('B', [3, 3, 3, 3, 3]), ...series('C', [3, 3, 3, 3, 3, 3]), ...series('D', [4, 4, 4], 2)];
  const findings = findPatterns(samples.reverse(), band);
  expect(findings.map(({ kind }) => kind)).toEqual(['isolated', 'sustained', 'recurring']);
  expect(findings[2].spans).toEqual(['A', 'B', 'C', 'D'].map((cycle) => ({ cycle, start: 2, end: 4, side: 'high' })));
});

it('同样多的周期先取更长的共同区间，再取更早的起点，最后偏高优先', () => {
  const samples = ['C', 'A', 'B'].flatMap((cycle) => series(cycle, [3, 3, 3, 0, -3, -3, -3, -3, 0, 3, 3, 3, 3]));
  const expected = ['A', 'B', 'C'].map((cycle) => ({ cycle, start: 4, end: 7, side: 'low' }));
  expect(findPatterns(samples, band).find((item) => item.kind === 'recurring')?.spans).toEqual(expected);
  const tied = ['F', 'E', 'D'].flatMap((cycle) => series(cycle, [3, 3, 3, 3], 4));
  expect(findPatterns([...samples, ...tied], band).find((item) => item.kind === 'recurring')?.spans).toEqual(['D', 'E', 'F'].map((cycle) => ({ cycle, start: 4, end: 7, side: 'high' })));
});

it('两个周期、偏向不同、只重合两格或中间缺测都不构成重复，连续段不能跨周期', () => {
  const pair = [...series('A', [3, 3, 3]), ...series('B', [3, 3, 3])];
  expect(findPatterns([...pair, ...series('C', [-3, -3, -3]), ...series('D', [3, 3, 3], 1), ...series('E', [3]), ...series('E', [3, 3], 2), ...series('F', [3, 3], 4)], band)).toEqual([]);
});

it('稀疏时间格不填补，空输入和常量没有模式', () => {
  const start = Number.MAX_SAFE_INTEGER - 2;
  const samples = ['A', 'B', 'C'].flatMap((cycle) => [...series(cycle, [-3, -3]), ...series(cycle, [-3, -3, -3], start)]);
  expect(findPatterns(samples, band)).toEqual([{ kind: 'recurring', spans: ['A', 'B', 'C'].map((cycle) => ({ cycle, start, end: start + 2, side: 'low' })) }]);
  expect(findPatterns([], band)).toEqual([]);
  expect(findPatterns(series('A', [-5, -5, -5, -5]), { lowerFence: -5, q1: -5, q3: -5, upperFence: -5 })).toEqual([]);
});

it('重复槽、非法周期、非法序号和非有限值拒绝整批输入', () => {
  const samples = series('A', [0, 6, 0]);
  for (const invalid of [{ slot: 1 }, { slot: -1 }, { slot: 0.5 }, { slot: 2 ** 53 }, { slot: NaN }, { cycle: ' ' }, { value: Infinity }, { value: NaN }]) {
    expect(() => findPatterns([...samples, { cycle: 'A', slot: 3, value: 0, ...invalid }], band)).toThrow(RangeError);
  }
  for (const invalid of [{ q3: -3 }, { lowerFence: 0 }, { upperFence: 1 }, { q1: NaN }, { upperFence: Infinity }]) {
    expect(() => findPatterns(samples, { ...band, ...invalid })).toThrow(RangeError);
  }
});
