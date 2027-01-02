// @vitest-environment node
import { expect, it } from 'vitest';

import { analyzeRelation, relationStats } from '../../agent/src/relation-stats';

import type { RelationPoint } from '../../agent/src/relation-stats';

function rows(values: number[]): RelationPoint[] {
  return values.map((y, id) => ({ id, label: '样本', x: id + 1, y }));
}

it('按配对读数计算相关系数和带截距的拟合，保留最大纵向偏差的行号和方向', () => {
  // 横纵轴去均值后的平方和分别为 10、26.8，交叉项之和为 4。
  const points = rows([1, 8, 3, 4, 5]);
  const { overall, groups } = analyzeRelation(points);
  expect(groups).toEqual([]);
  expect(overall.n).toBe(5);
  expect(overall.r).toBeCloseTo(4 / Math.sqrt(268), 13);
  expect(overall.fit).toEqual({ x0: 1, y0: 3.4, x1: 5, y1: 5 });
  expect(overall.extreme).toEqual({ id: 1, expected: 3.8, residual: 4.2 });

  const negative = relationStats(points.map((p) => ({ ...p, y: -p.y })));
  expect(negative.r).toBeCloseTo(-4 / Math.sqrt(268), 13);
  expect(negative.extreme).toEqual({ id: 1, expected: -3.8, residual: -4.2 });
});

it('换轴保留相关系数，但重新按新纵轴选取偏差', () => {
  const points = rows([1, 8, 3, 4, 5]);
  const swapped = relationStats(points.map((p) => ({ ...p, x: p.y, y: p.x })));
  expect(swapped.r).toBeCloseTo(4 / Math.sqrt(268), 13);
  expect(swapped.fit).toMatchObject({ x0: 1, x1: 8 });
  expect(swapped.extreme?.id).toBe(4);
  expect(swapped.extreme?.expected).toBeCloseTo(3 + (4 / 26.8) * 0.8, 13);
});

it('总体与组内方向可以相反，按首次出现分组，线段不超过组内的横轴范围', () => {
  const points = rows([3, 9, 2, 8, 1, 7]).map((p, i) => ({ ...p, x: Math.floor(i / 2) + (i % 2 ? 7 : 1), group: i % 2 ? '__proto__' : '总体' }));
  const snapshot = structuredClone(points);
  const { overall, groups } = analyzeRelation(points);
  expect(overall.r).toBeCloseTo(25 / 29, 13);
  expect(groups).toEqual([
    { name: '总体', stats: { n: 3, r: -1, fit: { x0: 1, x1: 3, y0: 3, y1: 1 }, extreme: null } },
    { name: '__proto__', stats: { n: 3, r: -1, fit: { x0: 7, x1: 9, y0: 9, y1: 7 }, extreme: null } },
  ]);
  expect(points).toEqual(snapshot);
});

it('零相关保留水平拟合线，绝对残差并列保留原表首行', () => {
  const parabola = relationStats(rows([1, 0, 1]));
  expect(parabola.r).toBe(0);
  expect(parabola.fit).toEqual({ x0: 1, y0: 2 / 3, x1: 3, y1: 2 / 3 });
  expect(parabola.extreme).toEqual({ id: 1, expected: 2 / 3, residual: -2 / 3 });

  const tied = rows([1, 3, 1, 3]).map((p, i) => ({ ...p, x: i < 2 ? 1 : 3 }));
  expect(relationStats(tied).extreme).toEqual({ id: 0, expected: 2, residual: -1 });
  expect(relationStats(tied.reverse()).extreme).toEqual({ id: 3, expected: 2, residual: 1 });
});

it('不足三行或任一轴为常数时不推断相关性，单个小组不影响其他组', () => {
  for (const sample of [[], rows([1]), rows([1, 2]), rows([1, 1, 1]), rows([1, 2, 3]).map((p) => ({ ...p, x: 4 }))]) {
    expect(relationStats(sample)).toEqual({ n: sample.length, r: null, fit: null, extreme: null });
  }
  const { overall, groups } = analyzeRelation(rows([1, 2, 3, 4]).map((p) => ({ ...p, group: p.id === 3 ? 'B' : 'A' })));
  expect(overall.r).toBeCloseTo(1);
  expect(groups.map((group) => group.stats.r)).toEqual([1, null]);
});

it('大偏置与不同单位下仍能识别小幅波动，十进制直线不标注浮点噪声', () => {
  const points = rows([1, 8, 3, 4, 5]).map((p) => ({ ...p, x: 1e15 + p.x, y: p.y * 1e-200 }));
  const stats = relationStats(points);
  expect(stats.r).toBeCloseTo(4 / Math.sqrt(268), 13);
  expect(stats.extreme?.id).toBe(1);
  expect(stats.extreme!.residual / 1e-200).toBeCloseTo(4.2, 13);
  for (const sample of [rows([0.1, 0.2, 0.3, 0.4, 0.5]), rows([-Number.MAX_VALUE, 0, Number.MAX_VALUE])]) {
    const line = relationStats(sample);
    expect(line.r).toBeCloseTo(1, 13);
    expect(line.extreme).toBeNull();
    expect(Number.isFinite(line.fit?.y1)).toBe(true);
  }
});

it('输入校验覆盖全表，跨组重复行号、缺组名或非法数值拒绝整批数据', () => {
  const points = rows([1, 2, 3]).map((p) => ({ ...p, group: 'A' }));
  for (const invalid of [{ id: 1 }, { id: -1 }, { id: 1.5 }, { id: 2 ** 53 }, { x: Infinity }, { y: NaN }, { group: ' ' }, { group: undefined }]) {
    const sample = [...points, { id: 3, label: '附加行', x: 2, y: 3, group: 'B', ...invalid }];
    expect(() => analyzeRelation(sample)).toThrow(RangeError);
    expect(() => relationStats(sample.reverse())).toThrow(RangeError);
  }
});
