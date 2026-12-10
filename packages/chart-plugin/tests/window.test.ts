import { describe, expect, it } from 'vitest';

import { indexByValue, windowIndices, windowLength, windowSlice } from '../src/main';

describe('window / 索引', () => {
  it('输入已升序时不排序，order 就是原下标', () => {
    const data = [10, 20, 30];
    const index = indexByValue(data, (value) => value);

    expect(index.sorted).toBe(true);
    expect(index.order).toEqual([0, 1, 2]);
    expect(index.values).toEqual([10, 20, 30]);
  });

  it('乱序时排序，order 指向原下标', () => {
    const data = [{ t: 30 }, { t: 10 }, { t: 20 }];
    const index = indexByValue(data, (row) => row.t);

    expect(index.sorted).toBe(false);
    expect(index.order).toEqual([1, 2, 0]);
    expect(index.values).toEqual([10, 20, 30]);
  });

  it('值无效的行不进索引：没有数值就无法定位', () => {
    const data = [{ t: 10 }, { t: null }, { t: Number.NaN }, { t: 20 }];
    const index = indexByValue(data, (row) => (row.t === null || Number.isNaN(row.t) ? undefined : (row.t as number)));

    expect(index.order).toEqual([0, 3]);
    expect(index.values).toEqual([10, 20]);
  });

  it('相同时按下标稳定排序', () => {
    const data = [{ t: 5 }, { t: 5 }, { t: 5 }];
    expect(indexByValue(data, (row) => row.t).order).toEqual([0, 1, 2]);
  });
});

describe('window / 区间', () => {
  const values = Array.from({ length: 100 }, (_, i) => i);

  it('区间按闭区间取，两端都包含', () => {
    expect(windowIndices(values, [10, 20])).toEqual({ start: 10, end: 21 });
  });

  it('反序 domain 自己取 min/max（y 轴常见的 [100, 0]）', () => {
    expect(windowIndices(values, [20, 10])).toEqual({ start: 10, end: 21 });
  });

  it('落在数据之间的端点取到覆盖它的两个点', () => {
    expect(windowIndices(values, [10.5, 19.5])).toEqual({ start: 11, end: 20 });
  });

  it('overscan 与 pad 都往两侧扩，且夹在边界内', () => {
    expect(windowIndices(values, [10, 20], { overscan: 2 })).toEqual({ start: 8, end: 23 });
    expect(windowIndices(values, [10, 20], { pad: 1 })).toEqual({ start: 9, end: 22 });
    expect(windowIndices(values, [10, 20], { overscan: 2, pad: 1 })).toEqual({ start: 7, end: 24 });
    expect(windowIndices(values, [0, 2], { overscan: 10 })).toEqual({ start: 0, end: 13 });
    expect(windowIndices(values, [97, 99], { overscan: 10 })).toEqual({ start: 87, end: 100 });
  });

  it('区间完全在数据之外时窗口为空', () => {
    expect(windowLength(windowIndices(values, [200, 300]))).toBe(0);
  });

  it('端点不是有限数时退化成全量：宁可多画，不能因为一个 NaN 清空整张图', () => {
    expect(windowIndices(values, [Number.NaN, 10])).toEqual({ start: 0, end: 100 });
    expect(windowIndices(values, [10, Number.POSITIVE_INFINITY])).toEqual({ start: 0, end: 100 });
  });

  it('空数据上是空窗口', () => {
    expect(windowIndices([], [0, 1])).toEqual({ start: 0, end: 0 });
  });
});

describe('window / 取片', () => {
  it('windowSlice 只切窗口内的一段', () => {
    const items = ['a', 'b', 'c', 'd'];
    expect(windowSlice(items, { start: 1, end: 3 })).toEqual(['b', 'c']);
  });

  it('越界区间被 slice 自动裁剪', () => {
    expect(windowSlice(['a', 'b'], { start: -3, end: 99 })).toEqual(['a', 'b']);
  });

  it('windowLength 不为负', () => {
    expect(windowLength({ start: 5, end: 2 })).toBe(0);
  });
});
