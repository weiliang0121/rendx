import { describe, expect, it } from 'vitest';

import { channelDomain, channelType, channelValue, domainKeys, domainRange, toKey, toNumber, unionDomain } from '../src/main';
import { bandScale, linearScale } from '../src/main';

describe('channel / 取值', () => {
  it('字段名与取值函数等价', () => {
    const rows = [{ month: '一月', value: 40 }];
    expect(channelValue({ field: 'value' }, rows[0], 0)).toBe(40);
    expect(channelValue({ field: (d: (typeof rows)[number]) => d.value * 2 }, rows[0], 0)).toBe(80);
  });

  it('非对象 datum 不抛错', () => {
    expect(channelValue({ field: 'x' }, null, 0)).toBeUndefined();
    expect(channelValue({ field: 'x' }, 42, 0)).toBeUndefined();
  });

  it('toNumber：Date 收成时间戳，无效值返回 undefined 而不是 0', () => {
    expect(toNumber(new Date(Date.UTC(2024, 0, 1)))).toBe(Date.UTC(2024, 0, 1));
    expect(toNumber('12.5')).toBe(12.5);
    expect(toNumber(0)).toBe(0);
    expect(toNumber(null)).toBeUndefined();
    expect(toNumber(undefined)).toBeUndefined();
    expect(toNumber('')).toBeUndefined();
    expect(toNumber(Number.NaN)).toBeUndefined();
    expect(toNumber(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(toNumber('abc')).toBeUndefined();
  });

  it('toKey：只产出字符串或数字', () => {
    expect(toKey('一月')).toBe('一月');
    expect(toKey(3)).toBe(3);
    expect(toKey(new Date(0))).toBe(0);
    expect(toKey(true)).toBe('true');
    expect(toKey({ a: 1 })).toBe('[object Object]');
  });
});

describe('channel / 域形态', () => {
  const rows = [
    { month: '一月', value: 20 },
    { month: '二月', value: 80 },
    { month: '三月', value: 40 },
  ];

  it('显式 type 优先', () => {
    expect(channelType({ field: 'value', type: 'ordinal' }, rows)).toBe('ordinal');
    expect(channelType({ field: 'month', type: 'continuous' }, rows)).toBe('continuous');
  });

  it('已有标度按其能力判断：有 bandwidth 是类别，有 ticks 是连续', () => {
    expect(channelType({ field: 'month', scale: bandScale({ domain: [], range: [0, 1] }) }, rows)).toBe('ordinal');
    expect(channelType({ field: 'value', scale: linearScale({ domain: [0, 1], range: [0, 1] }) }, rows)).toBe('continuous');
  });

  it('没有标度时看数据：全是有限数字就是连续', () => {
    expect(channelType({ field: 'value' }, rows)).toBe('continuous');
    expect(channelType({ field: 'month' }, rows)).toBe('ordinal');
    // 数字当类别必须显式声明，否则会被当成连续轴
    expect(channelType({ field: 'year' }, [{ year: 2020 }, { year: 2021 }])).toBe('continuous');
    expect(channelType({ field: 'year', type: 'ordinal' }, [{ year: 2020 }, { year: 2021 }])).toBe('ordinal');
  });
});

describe('channel / 域聚合', () => {
  it('连续域只留 min / max / 有效值个数', () => {
    const rows = [{ v: 30 }, { v: -5 }, { v: 12 }];
    expect(channelDomain({ field: 'v' }, rows)).toEqual({ type: 'continuous', min: -5, max: 30, count: 3 });
  });

  it('缺值不参与连续域，也不被当成 0', () => {
    const rows: { v?: number | null }[] = [{ v: 10 }, { v: null }, { v: undefined }, { v: 20 }, {}];
    expect(channelDomain({ field: 'v' }, rows)).toEqual({ type: 'continuous', min: 10, max: 20, count: 2 });
  });

  it('一个脏字符串会把整列判成类别；要按数值画就显式写 type', () => {
    const rows: { v: number | string }[] = [{ v: 10 }, { v: 'N/A' }, { v: 20 }];
    // 推断不做事后稀释：列里只要有一个非数值，就当类别列——否则图表会静默地少掉一根柱
    expect(channelDomain({ field: 'v' }, rows)).toEqual({ type: 'ordinal', keys: [10, 'N/A', 20] });
    // 占位符场景就显式声明，脏值会当缺值跳过
    expect(channelDomain({ field: 'v', type: 'continuous' }, rows)).toEqual({ type: 'continuous', min: 10, max: 20, count: 2 });
  });

  it('类别域按首次出现顺序去重', () => {
    const rows = [{ m: 'b' }, { m: 'a' }, { m: 'b' }, { m: 'c' }];
    expect(channelDomain({ field: 'm' }, rows)).toEqual({ type: 'ordinal', keys: ['b', 'a', 'c'] });
  });

  it('没有任何有效值时返回 undefined，而不是 [0,1]', () => {
    expect(channelDomain({ field: 'v' }, [])).toBeUndefined();
    expect(channelDomain({ field: 'v' }, [{ v: null }, {}])).toBeUndefined();
  });

  it('冻结数据不会抛错，也不会被改写', () => {
    const rows = Object.freeze([Object.freeze({ m: 'a', v: 1 }), Object.freeze({ m: 'b', v: 2 })]);
    const snapshot = JSON.parse(JSON.stringify(rows));
    expect(() => channelDomain({ field: 'm' }, rows)).not.toThrow();
    expect(channelDomain({ field: 'v' }, rows)).toEqual({ type: 'continuous', min: 1, max: 2, count: 2 });
    expect(JSON.parse(JSON.stringify(rows))).toEqual(snapshot);
  });
});

describe('channel / 合并', () => {
  it('连续域取并集', () => {
    const merged = unionDomain([
      { type: 'continuous', min: 0, max: 10, count: 2 },
      { type: 'continuous', min: -5, max: 3, count: 2 },
    ]);
    expect(merged).toEqual({ type: 'continuous', min: -5, max: 10, count: 4 });
  });

  it('类别域拼接并保持首次出现顺序', () => {
    const merged = unionDomain([
      { type: 'ordinal', keys: ['a', 'b'] },
      { type: 'ordinal', keys: ['b', 'c'] },
    ]);
    expect(merged).toEqual({ type: 'ordinal', keys: ['a', 'b', 'c'] });
  });

  it('类型冲突以类别为准：字符串放不进线性域', () => {
    const merged = unionDomain([
      { type: 'continuous', min: 0, max: 1, count: 2 },
      { type: 'ordinal', keys: ['a'] },
    ]);
    expect(merged).toEqual({ type: 'ordinal', keys: ['a'] });
  });

  it('空输入返回 undefined', () => {
    expect(unionDomain([undefined, undefined])).toBeUndefined();
  });

  it('domainRange / domainKeys 是取值的唯一入口', () => {
    const ordinal = { type: 'ordinal', keys: ['a', 'b', 'c'] } as const;
    const continuous = { type: 'continuous', min: 2, max: 8, count: 3 } as const;
    expect(domainKeys(ordinal)).toEqual(['a', 'b', 'c']);
    expect(domainKeys(continuous)).toEqual([]);
    expect(domainRange(continuous)).toEqual([2, 8]);
    expect(domainRange(undefined)).toEqual([0, 1]);
  });
});
