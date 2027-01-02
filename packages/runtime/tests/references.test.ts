// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { createSeriesReferences } from '../src/main';

import type { SeriesData, SeriesReferences } from '../src/main';

const data = {
  labels: ['公司📈', 'Q"2', ' e\u0301 '],
  series: [
    { name: '毛利', values: [-0, 0.2, -1e-9] },
    { name: '公司📈', values: [2.5, 1e21, 3] },
  ],
} as const;

describe('createSeriesReferences', () => {
  it('固定跨环境回放结果，忽略字段顺序、额外属性和零的符号', () => {
    const expected: SeriesReferences = {
      datasetId: 'D813926951848549',
      labels: ['L254364', 'L960440', 'L250215'],
      series: ['S504617', 'S254364'],
    };
    expect(createSeriesReferences(data, '图/1')).toEqual(expected);
    const chart = {
      title: '示例',
      series: data.series.map(({ name, values }) => ({ values: values.map((value) => value || 0), name, color: 'red' })),
      labels: data.labels,
    };
    expect(createSeriesReferences(chart, '图/1')).toEqual(expected);
    expect(createSeriesReferences(data)).toEqual(createSeriesReferences(data, ''));
  });

  it('数据集绑定命名空间、标签、系列名称和数值，名称不做修剪或 Unicode 归一化', () => {
    const refs = createSeriesReferences(data);
    const renamed = createSeriesReferences({ ...data, labels: ['公司📈', 'Q"2', ' é '] });
    const trimmed = createSeriesReferences({ ...data, labels: ['公司📈', 'Q"2', 'e\u0301'] });
    const changed = createSeriesReferences({ ...data, series: [{ ...data.series[0], values: [0, 0.2, -2e-9] }, data.series[1]] });
    const series = createSeriesReferences({ ...data, series: [{ ...data.series[0], name: '净利' }, data.series[1]] });
    const scoped = createSeriesReferences(data, '元');
    expect(new Set([refs, renamed, trimmed, changed, series, scoped].map((item) => item.datasetId)).size).toBe(6);
    expect(new Set([refs, renamed, trimmed].map((item) => item.labels[2])).size).toBe(3);
    expect(series.series[0]).not.toBe(refs.series[0]);
    for (const item of [changed, scoped]) expect(item).toMatchObject({ labels: refs.labels, series: refs.series });
  });

  it('重排和筛选后按新顺序输出，保留无冲突的名称 ID，返回数组与输入和其他调用隔离', () => {
    const before = structuredClone(data);
    const refs = createSeriesReferences(data);
    const bySeries = createSeriesReferences({ ...data, series: [...data.series].reverse() });
    const byLabel = createSeriesReferences({ labels: [...data.labels].reverse(), series: data.series.map(({ name, values }) => ({ name, values: [...values].reverse() })) });
    expect(bySeries.datasetId).not.toBe(refs.datasetId);
    expect(byLabel.datasetId).not.toBe(refs.datasetId);
    expect(bySeries.series).toEqual([...refs.series].reverse());
    expect(byLabel.labels).toEqual([...refs.labels].reverse());
    const subset = createSeriesReferences({ labels: [data.labels[2]], series: [{ name: data.series[1].name, values: [3] }] });
    expect(subset).toMatchObject({ labels: [refs.labels[2]], series: [refs.series[1]] });
    refs.series.length = 0;
    refs.labels.length = 0;
    expect(createSeriesReferences(data)).toMatchObject({ labels: bySeries.labels, series: byLabel.series });
    expect(data).toStrictEqual(before);
  });

  it('同域六位 ID 冲突时按原文排序追加序号，移除冲突成员后恢复短 ID', () => {
    function both(names: string[]) {
      return createSeriesReferences({ labels: names, series: names.map((name) => ({ name, values: names.map(() => 1) })) });
    }
    const refs = both(['地区798', '城市0', '地区3700']);
    expect(refs.labels).toEqual(['L5587852', 'L091867', 'L5587851']);
    expect(refs.series).toEqual(['S5587852', 'S091867', 'S5587851']);
    expect(both(['地区3700', '城市0', '地区798'])).toMatchObject({ labels: [...refs.labels].reverse(), series: [...refs.series].reverse() });
    expect(both(['地区798'])).toMatchObject({ labels: ['L558785'], series: ['S558785'] });
  });

  it('拒绝无效命名空间、空数据、重复名称、未对齐或非有限数值', () => {
    expect(() => createSeriesReferences(data, null as unknown as string)).toThrow(TypeError);
    for (const invalid of [null, { ...data, series: [] }, { ...data, labels: [] }, { ...data, labels: ['a', 'a', 'b'] }, { ...data, series: [data.series[0], data.series[0]] }, ...[[1], [1, 2, Infinity], [1, NaN, 3]].map((values) => ({ ...data, series: [data.series[0], { name: 'y', values }] }))]) {
      expect(() => createSeriesReferences(invalid as SeriesData)).toThrow(TypeError);
    }
  });
});
